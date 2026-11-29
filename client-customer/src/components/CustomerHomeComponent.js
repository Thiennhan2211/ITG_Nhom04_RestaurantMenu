import React, { Component } from 'react';
import axios from 'axios';
import '../css/CustomerHomeComponent.css';
import ProductDetailComponent from './ProductDetailComponent';
import ServiceModalComponent from './ServiceModalComponent';
import CartModalComponent from './CartModalComponent';

const getTableNumberFromContext = () => {
  const normalize = (value) => {
    const number = Number(String(value || '').match(/\d+/)?.[0]);
    return Number.isInteger(number) && number >= 1 && number <= 12
      ? String(number).padStart(2, '0')
      : '';
  };
  const fromUrl = normalize(new URLSearchParams(window.location.search).get('table'));
  if (fromUrl) {
    try { window.sessionStorage.setItem('qrmenuTableNumber', fromUrl); } catch (error) { /* Storage may be unavailable in private browsing. */ }
    return fromUrl;
  }
  try {
    return normalize(window.sessionStorage.getItem('qrmenuTableNumber'));
  } catch (error) {
    return '';
  }
};

const getAdminLoginUrl = () => {
  const isLocalCustomerDevServer = process.env.NODE_ENV === 'development'
    && ['localhost', '127.0.0.1'].includes(window.location.hostname)
    && window.location.port === '3002';
  const configuredUrl = String(process.env.REACT_APP_ADMIN_LOGIN_URL || '').trim();
  if (configuredUrl) {
    const loginUrl = new URL(configuredUrl, window.location.origin);
    if (isLocalCustomerDevServer && loginUrl.origin === window.location.origin) loginUrl.port = '3001';
    return loginUrl;
  }

  const adminOrigin = isLocalCustomerDevServer
    ? `${window.location.protocol}//${window.location.hostname}:3001`
    : window.location.origin;
  return new URL('/admin/login', adminOrigin);
};

class CustomerHomeComponent extends Component {
  constructor(props) {
    super(props);
    this.isFetchingProducts = false;
    this.isFetchingOrderHistory = false;
    this.menuUpdateChannel = null;
    this.liveRefreshTimer = null;
    const tableNumber = getTableNumberFromContext() || '01';
    this.state = {
      categories: [],
      products: [],
      selectedCategory: 'all',
      searchTerm: '',
      tableName: `Bàn ${String(tableNumber).padStart(2, '0')}`,
      accountName: localStorage.getItem('username') || 'Khách hàng',
      cart: [],
      isSubmittingOrder: false,
      cancellingOrderId: '',
      orderHistory: [],
      historyTab: 'current',
      historyLoading: false,
      availableVouchers: [],
      canUseVouchers: false,
      voucherAccessChecked: false,
      voucherCode: '',
      appliedVoucher: null,
      voucherError: '',
      isApplyingVoucher: false,
      selectedProductForDetail: null,
      showServiceModal: false,
      showCartModal: false,
      notification: null
    };
  }

  componentWillUnmount() {
    clearTimeout(this.notificationTimer);
    clearInterval(this.liveRefreshTimer);
    this.menuUpdateChannel?.close();
  }

  componentDidMount() {
    if (!localStorage.getItem('token')) {
      const loginUrl = getAdminLoginUrl();
      loginUrl.searchParams.set('table', getTableNumberFromContext() || '01');
      window.location.replace(loginUrl.toString());
      return;
    }
    this.fetchMenuData();
    this.fetchOrderHistory();
    this.fetchAvailableVouchers();
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        this.menuUpdateChannel = new BroadcastChannel('van-lang-menu-updates');
        this.menuUpdateChannel.onmessage = (event) => {
          if (event.data?.type === 'refresh') this.fetchMenuProducts();
        };
      } catch (error) {
        this.menuUpdateChannel = null;
      }
    }
    this.liveRefreshTimer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      this.fetchMenuProducts();
      if (this.state.showCartModal) this.fetchOrderHistory(true);
    }, 3000);
    const storedUsername = localStorage.getItem('username');
    if (storedUsername) {
      this.setState({ accountName: storedUsername });
    }
  }

  fetchMenuData = () => {
    const token = localStorage.getItem('token');
    const headers = token ? { 'x-access-token': token, 'Authorization': token } : {};

    // Gọi API kèm header authorization nếu cần
    axios.get('/api/admin/categories', { headers })
      .then(res => {
        if (Array.isArray(res.data)) {
          this.setState({ categories: res.data });
        }
      })
      .catch(err => console.error("Lỗi tải danh mục:", err));

    this.fetchMenuProducts(false);
  }

  fetchMenuProducts = async (silent = true) => {
    if (this.isFetchingProducts) return;
    this.isFetchingProducts = true;
    const token = localStorage.getItem('token');
    const headers = token ? { 'x-access-token': token, 'Authorization': token } : {};
    try {
      const response = await axios.get('/api/admin/products', { headers });
      if (Array.isArray(response.data)) {
        const previousSubtotal = this.getCartSubtotal();
        this.setState((state) => {
          const selectedProduct = state.selectedProductForDetail;
          const updatedSelection = selectedProduct
            ? response.data.find(product => String(product._id) === String(selectedProduct._id))
            : null;
          return {
            products: response.data,
            selectedProductForDetail: selectedProduct && updatedSelection?.status !== 'Inactive'
              ? updatedSelection
              : null
          };
        }, () => {
          const currentSubtotal = this.getCartSubtotal();
          if (currentSubtotal === previousSubtotal || !this.state.appliedVoucher) return;
          if (currentSubtotal > 0) {
            this.handleApplyVoucher(this.state.appliedVoucher.code);
          } else {
            this.setState({
              appliedVoucher: null,
              voucherError: 'Giỏ hàng chưa có món đang bán để áp dụng mã ưu đãi.'
            });
          }
        });
      }
    } catch (error) {
      if (!silent) console.error('Không thể tải thực đơn:', error);
    } finally {
      this.isFetchingProducts = false;
    }
  }

  fetchOrderHistory = async (silent = false) => {
    if (this.isFetchingOrderHistory) return;
    this.isFetchingOrderHistory = true;
    if (!silent) this.setState({ historyLoading: true });
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get('/api/admin/customer/orders', {
        headers: token ? { 'x-access-token': token } : {}
      });
      this.setState({ orderHistory: Array.isArray(response.data) ? response.data : [] });
    } catch (error) {
      if (!silent) console.error('Không thể tải lịch sử đơn hàng:', error);
    } finally {
      this.isFetchingOrderHistory = false;
      if (!silent) this.setState({ historyLoading: false });
    }
  }

  cancelCustomerOrder = async (orderId) => {
    if (!orderId || this.state.cancellingOrderId) return;
    this.setState({ cancellingOrderId: orderId });
    try {
      const token = localStorage.getItem('token');
      await axios.put(`/api/admin/customer/orders/${orderId}/cancel`, {}, {
        headers: token ? { 'x-access-token': token } : {}
      });
      await this.fetchOrderHistory();
      this.showNotification('Đơn hàng đã được huỷ.', 'success');
    } catch (error) {
      this.showNotification(error.response?.data?.message || 'Không thể huỷ đơn hàng lúc này.', 'error');
    } finally {
      this.setState({ cancellingOrderId: '' });
    }
  }

  fetchAvailableVouchers = async () => {
    try {
      const token = localStorage.getItem('token');
      const response = await axios.get('/api/admin/customer-vouchers', {
        headers: token ? { 'x-access-token': token } : {}
      });
      this.setState({
        canUseVouchers: Boolean(response.data?.canUseVouchers),
        voucherAccessChecked: true,
        availableVouchers: Array.isArray(response.data?.vouchers) ? response.data.vouchers : []
      });
    } catch (error) {
      this.setState({ canUseVouchers: false, voucherAccessChecked: true, availableVouchers: [] });
      if (error.response?.status !== 403) console.error('Không thể tải mã ưu đãi:', error);
    }
  }

  getAvailableCart = (cart = this.state.cart, products = this.state.products) => cart.filter((item) => {
    const currentProduct = products.find(product => String(product._id) === String(item._id));
    return Boolean(currentProduct && (!currentProduct.status || currentProduct.status === 'Active'));
  })

  getCartSubtotal = (cart = this.getAvailableCart()) => cart.reduce(
    (sum, item) => sum + Number(item.totalPrice ?? Number(item.price || 0) * Number(item.quantity || 0)), 0
  )

  handleAddToCart = (itemWithDetails) => {
    const cart = [...this.state.cart, itemWithDetails];
    const appliedCode = this.state.appliedVoucher?.code;
    this.setState({ cart, selectedProductForDetail: null }, () => {
      if (appliedCode) this.handleApplyVoucher(appliedCode);
    });
  }

  handleVoucherCodeChange = (voucherCode) => {
    const appliedVoucher = this.state.appliedVoucher?.code?.toUpperCase() === voucherCode.trim().toUpperCase()
      ? this.state.appliedVoucher
      : null;
    this.setState({ voucherCode, appliedVoucher, voucherError: '' });
  }

  handleApplyVoucher = async (rawCode = this.state.voucherCode) => {
    if (!this.state.canUseVouchers) return;
    const code = String(rawCode || '').trim();
    if (!code) {
      this.setState({ voucherError: 'Vui lòng nhập hoặc chọn mã ưu đãi.' });
      return;
    }
    const subtotal = this.getCartSubtotal();
    if (subtotal <= 0) {
      this.setState({ voucherError: 'Thêm món vào giỏ trước khi áp dụng mã.' });
      return;
    }
    this.setState({ isApplyingVoucher: true, voucherError: '' });
    try {
      const token = localStorage.getItem('token');
      const response = await axios.post('/api/admin/customer-vouchers/validate', { code, subtotal }, {
        headers: token ? { 'x-access-token': token } : {}
      });
      this.setState({ voucherCode: response.data.code, appliedVoucher: response.data, voucherError: '' });
    } catch (error) {
      this.setState({
        appliedVoucher: null,
        voucherError: error.response?.data?.message || 'Không thể áp dụng mã ưu đãi.'
      });
    } finally {
      this.setState({ isApplyingVoucher: false });
    }
  }

  handleClearVoucher = () => this.setState({ voucherCode: '', appliedVoucher: null, voucherError: '' });

  handleHistoryTabChange = (historyTab) => this.setState({ historyTab });

  openCartModal = () => this.setState({ showCartModal: true }, () => this.fetchOrderHistory(true));

  showNotification = (message, type = 'success') => {
    clearTimeout(this.notificationTimer);
    this.setState({ notification: { message, type } });
    this.notificationTimer = setTimeout(() => this.setState({ notification: null }), 4000);
  }

  getEffectiveVoucher = () => {
    const { appliedVoucher } = this.state;
    if (!appliedVoucher) return null;
    const subtotal = this.getCartSubtotal();
    const rawDiscount = appliedVoucher.discountType === 'percent'
      ? subtotal * Number(appliedVoucher.discount || 0) / 100
      : Number(appliedVoucher.discount || appliedVoucher.discountAmount || 0);
    return { ...appliedVoucher, discountAmount: Math.min(subtotal, Math.max(0, Math.round(rawDiscount))) };
  }

  handleSubmitOrder = async () => {
    const cart = this.getAvailableCart();
    const { tableName } = this.state;
    if (cart.length === 0) {
      this.showNotification('Hãy chọn ít nhất một món trước khi gửi bếp.', 'warning');
      return;
    }
    if (this.state.isSubmittingOrder) return;
    this.setState({ isSubmittingOrder: true });
    try {
      const token = localStorage.getItem('token');
      await axios.post('/api/admin/orders', {
        tableNo: tableName,
        voucherCode: this.state.appliedVoucher?.code || '',
        items: cart.map(item => ({
          product: item._id,
          quantity: item.quantity,
          note: item.note,
          selectedToppings: item.selectedToppings,
          drinkOptions: item.drinkOptions
        }))
      }, {
        headers: token ? { 'x-access-token': token } : {}
      });
    } catch (error) {
      this.showNotification(error.response?.data?.message || 'Không thể gửi đơn hàng. Vui lòng thử lại.', 'error');
      this.setState({ isSubmittingOrder: false });
      return;
    }
    this.setState({
      showCartModal: false,
      cart: this.state.cart.filter(item => !cart.some(orderedItem => String(orderedItem._id) === String(item._id))),
      voucherCode: '',
      appliedVoucher: null,
      voucherError: '',
      isSubmittingOrder: false
    });
    this.fetchOrderHistory();
    this.fetchAvailableVouchers();
    this.showNotification(`Đã gửi ${cart.length} món của ${tableName} tới bếp.`, 'success');
  }

  handleSendServiceRequest = async (serviceContent) => {
    try {
      await axios.post('/api/admin/service-requests', {
        tableNo: this.state.tableName,
        content: serviceContent
      });
      this.setState({ showServiceModal: false });
      this.showNotification(`Yêu cầu “${serviceContent}” đã được gửi đến nhân viên phục vụ.`, 'success');
    } catch (error) {
      this.showNotification(error.response?.data?.message || 'Không thể gửi yêu cầu phục vụ. Vui lòng thử lại.', 'error');
    }
  }

  handleLogout = () => {
    const tableNumber = getTableNumberFromContext() || String(this.state.tableName.match(/\d+/)?.[0] || '01');
    try { window.sessionStorage.setItem('qrmenuTableNumber', tableNumber); } catch (error) { /* Storage may be unavailable in private browsing. */ }
    localStorage.removeItem('token');
    localStorage.removeItem('role');
    localStorage.removeItem('username');

    const loginUrl = getAdminLoginUrl();
    loginUrl.searchParams.set('loggedOut', '1');
    loginUrl.searchParams.set('table', tableNumber);
    window.location.replace(loginUrl.toString());
  }

  render() {
    const { 
      categories, 
      products, 
      selectedCategory, 
      searchTerm, 
      tableName, 
      accountName, 
      cart, 
      orderHistory,
      historyTab,
      historyLoading,
      availableVouchers,
      canUseVouchers,
      voucherAccessChecked,
      voucherCode,
      voucherError,
      isApplyingVoucher,
      selectedProductForDetail, 
      showServiceModal, 
      showCartModal,
      notification
    } = this.state;

    const filteredProducts = products.filter(item => {
      const matchCat = selectedCategory === 'all' || item.category?._id === selectedCategory || item.category === selectedCategory;
      const matchSearch = item.name.toLowerCase().includes(searchTerm.toLowerCase());
      return matchCat && matchSearch && (!item.status || item.status === 'Active');
    });

    const availableCart = this.getAvailableCart();
    const totalCartCount = availableCart.reduce((sum, item) => sum + item.quantity, 0);

    return (
      <div className="customer-home-container">
        {/* HEADER MENU */}
        <div className="customer-header">
          <div className="header-content-wrapper">
            <div className="header-top-row">
              <div className="customer-brand">
                <strong className="customer-brand-name">Nhà hàng Văn Lang</strong>
                <span className="customer-table-label">Thực đơn · {tableName}</span>
              </div>
              <div className="user-greeting-area">
                <span className="greeting-text">Chào: <b>{accountName}</b></span>
                <button className="btn-logout-inline" onClick={this.handleLogout}>
                  Đăng xuất
                </button>
              </div>
            </div>

            <div className="header-actions">
              <div className="search-box">
                <span>🔍</span>
                <input 
                  type="text" 
                  placeholder="Tìm kiếm món ăn..." 
                  value={searchTerm}
                  onChange={(e) => this.setState({ searchTerm: e.target.value })}
                />
              </div>
              <button className="action-btn" onClick={() => this.setState({ showServiceModal: true })}>
                Gọi phục vụ
              </button>
              <button className="action-btn" onClick={this.openCartModal}>
                Món đã gọi ({totalCartCount})
              </button>
            </div>
          </div>
        </div>

        {/* NỘI DUNG CHÍNH (FLEXIBLE WRAPPER) */}
        <div className="customer-body">
          <div className="category-filter">
            <button 
              className={`cat-pill ${selectedCategory === 'all' ? 'active' : ''}`}
              onClick={() => this.setState({ selectedCategory: 'all' })}
            >
              Tất cả
            </button>
            {categories.map(cat => (
              <button 
                key={cat._id}
                className={`cat-pill ${selectedCategory === cat._id ? 'active' : ''}`}
                onClick={() => this.setState({ selectedCategory: cat._id })}
              >
                {cat.name}
              </button>
            ))}
          </div>

          <div className="section-info">
            <span>Danh sách món ({filteredProducts.length})</span>
          </div>

          {/* GRID TỰ ĐỘNG CHUYỂN CỘT TRÊN MÁY TÍNH & 1 CỘT TRÊN DI ĐỘNG */}
          <div className="product-grid">
            {filteredProducts.length > 0 ? filteredProducts.map(prod => (
              <div 
                key={prod._id} 
                className="product-card"
                onClick={() => this.setState({ selectedProductForDetail: prod })}
              >
                <div className="product-info-left">
                  <img 
                    src={prod.image || 'https://via.placeholder.com/150'} 
                    alt={prod.name} 
                    className="product-img" 
                  />
                  <div className="product-details">
                    <h4>{prod.name}</h4>
                    <p className="product-price">
                      {Number(prod.price || 0).toLocaleString('vi-VN')}đ
                    </p>
                  </div>
                </div>
                <button 
                  className="btn-add-item"
                  onClick={(e) => {
                    e.stopPropagation();
                    this.setState({ selectedProductForDetail: prod });
                  }}
                >
                  +
                </button>
              </div>
            )) : (
              <div className="empty-products-msg">
                Không tìm thấy món ăn phù hợp.
              </div>
            )}
          </div>
        </div>

        {/* POPUP MODALS */}
        {selectedProductForDetail && (
          <ProductDetailComponent 
            product={selectedProductForDetail}
            onClose={() => this.setState({ selectedProductForDetail: null })}
            onAddToCart={this.handleAddToCart}
          />
        )}

        {showServiceModal && (
          <ServiceModalComponent 
            onClose={() => this.setState({ showServiceModal: false })}
            onSubmitService={this.handleSendServiceRequest}
          />
        )}

        {showCartModal && (
          <CartModalComponent 
            cart={availableCart}
            temporarilyUnavailableCount={Math.max(0, cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0) - totalCartCount)}
            orders={orderHistory}
            activeTab={historyTab}
            historyLoading={historyLoading}
            availableVouchers={availableVouchers}
            canUseVouchers={canUseVouchers}
            voucherAccessChecked={voucherAccessChecked}
            voucherCode={voucherCode}
            appliedVoucher={this.getEffectiveVoucher()}
            voucherError={voucherError}
            isApplyingVoucher={isApplyingVoucher}
            isSubmittingOrder={this.state.isSubmittingOrder}
            cancellingOrderId={this.state.cancellingOrderId}
            onHistoryTabChange={this.handleHistoryTabChange}
            onVoucherCodeChange={this.handleVoucherCodeChange}
            onApplyVoucher={this.handleApplyVoucher}
            onSelectVoucher={(code) => this.handleApplyVoucher(code)}
            onClearVoucher={this.handleClearVoucher}
            onClose={() => this.setState({ showCartModal: false })}
            onSubmitOrder={this.handleSubmitOrder}
            onCancelOrder={this.cancelCustomerOrder}
          />
        )}

        {notification && (
          <div className={`customer-notification customer-notification-${notification.type}`} role={notification.type === 'error' ? 'alert' : 'status'}>
            <span className="customer-notification-icon" aria-hidden="true">{notification.type === 'error' ? '!' : notification.type === 'warning' ? 'i' : '✓'}</span>
            <span>{notification.message}</span>
            <button type="button" onClick={() => this.setState({ notification: null })} aria-label="Đóng thông báo">×</button>
          </div>
        )}
      </div>
    );
  }
}

export default CustomerHomeComponent;
