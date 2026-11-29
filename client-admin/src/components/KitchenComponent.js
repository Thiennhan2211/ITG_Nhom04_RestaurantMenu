import React, { Component } from 'react';
import axios from 'axios';
import '../css/KitchenComponent.css';
import ToastNotificationComponent from './ToastNotificationComponent';

const formatDrinkOptions = (options) => {
  if (!options) return '';
  const iceLabels = { normal: 'Đá thường', less: 'Ít đá', none: 'Không đá' };
  return `${iceLabels[options.ice] || iceLabels.normal} · ${Number(options.sugar ?? 100)}% đường`;
};
const formatTableName = (table) => {
  const number = String(table || '').match(/\d+/)?.[0];
  return number ? `Bàn ${String(Number(number)).padStart(2, '0')}` : 'Mang về';
};
const formatAverageTime = (minutes) => {
  if (minutes == null || !Number.isFinite(Number(minutes))) return 'Chưa có';
  const totalMinutes = Math.max(0, Math.round(Number(minutes)));
  if (totalMinutes < 1) return '< 1 Phút';
  const hours = Math.floor(totalMinutes / 60);
  const remainingMinutes = totalMinutes % 60;
  if (!hours) return `${totalMinutes} Phút`;
  return remainingMinutes ? `${hours} Giờ ${remainingMinutes} Phút` : `${hours} Giờ`;
};

class KitchenComponent extends Component {
  constructor(props) {
    super(props);
    this.state = {
      pendingTickets: [],
      completedItems: [],
      toast: null,
      stats: {
        pendingCount: 0,
        cookingCount: 0,
        todayDoneCount: 0,
        avgTime: 'Chưa có'
      }
    };
  }

  componentDidMount() {
    this.fetchRealKitchenData();
    // Tự động làm mới dữ liệu bếp mỗi 4 giây (Real-time polling)
    this.timerID = setInterval(() => this.fetchRealKitchenData(), 4000);
  }

  componentWillUnmount() {
    clearInterval(this.timerID);
    clearTimeout(this.toastTimer);
  }

  showToast = (message, type = 'success') => {
    clearTimeout(this.toastTimer);
    this.setState({ toast: { message, type } });
    this.toastTimer = setTimeout(() => this.setState({ toast: null }), 3500);
  }

  // Gọi API lấy dữ liệu thực tế từ MongoDB
  fetchRealKitchenData = () => {
    const token = localStorage.getItem('token');
    const headers = { 'x-access-token': token };
    axios.get('/api/admin/orders/kitchen-average', { headers })
      .then(({ data }) => {
        this.setState(previous => ({
          stats: { ...previous.stats, avgTime: formatAverageTime(data?.averageMinutes) }
        }));
      })
      .catch(err => console.error('Lỗi tải thời gian hoàn thành trung bình:', err));

    axios.get('/api/admin/orders', {
      headers
    })
    .then((res) => {
      if (Array.isArray(res.data)) {
        const allOrders = res.data.map(order => ({
          ...order,
          table: order.tableNo || order.table
        }));

        // Bếp là nơi duy nhất nhận đơn và chuyển đơn sang trạng thái chế biến.
        const activeOrders = allOrders.filter(o => ['PENDING', 'COOKING', 'APPROVED'].includes(o.status));
        
        const now = Date.now();
        const pendingTickets = activeOrders.map((order) => {
          const parsedCreatedTime = new Date(order.cdate || now).getTime();
          const createdAt = Number.isFinite(parsedCreatedTime) ? parsedCreatedTime : now;
          const ageMinutes = Math.max(0, Math.floor((now - createdAt) / 60000));
          const isOverdue = ageMinutes >= 15;

          return {
            id: order._id,
            tableName: formatTableName(order.table),
            status: ['COOKING', 'APPROVED'].includes(order.status) ? 'COOKING' : 'PENDING',
            timeAgo: `${Math.max(1, ageMinutes)} phút trước`,
            ageMinutes,
            createdAt,
            isOverdue,
            urgency: isOverdue ? 'urgent' : 'normal',
            items: order.items && order.items.length > 0 
              ? order.items.map(i => ({
                  name: i.product?.name || i.name || 'Món ăn',
                  quantity: i.quantity || 1,
                  note: [
                    i.note,
                    ...Object.entries(i.selectedToppings || {}).map(([name, quantity]) => `${name} x${quantity}`),
                    formatDrinkOptions(i.drinkOptions)
                  ].filter(Boolean).join(' · ')
                }))
              : [{ name: 'Món ăn từ khách hàng', quantity: 1, note: '' }]
          };
        }).sort((a, b) => {
          if (a.isOverdue !== b.isOverdue) return a.isOverdue ? -1 : 1;
          if (a.isOverdue) return b.ageMinutes - a.ageMinutes;
          return a.createdAt - b.createdAt;
        });

        // 2. Lọc các đơn hàng đã hoàn thành (COMPLETED) trong ngày để đưa vào cột "Món Vừa Ra Bếp"
        const twoHoursAgo = Date.now() - 2 * 60 * 60 * 1000;
        const completedOrders = allOrders
          .filter(order => order.status === 'COMPLETED')
          .map(order => ({
            ...order,
            finishedAt: new Date(order.completedAt || order.cdate || Date.now())
          }))
          .filter(order => !Number.isNaN(order.finishedAt.getTime()) && order.finishedAt.getTime() >= twoHoursAgo)
          .sort((a, b) => b.finishedAt - a.finishedAt);
        const completedItems = [];
        
        completedOrders.forEach((ord) => {
          if (ord.items) {
            ord.items.forEach((it, itemIndex) => {
              const doneTime = ord.finishedAt;
              const timeStr = doneTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              completedItems.push({
                id: `${ord._id}-${itemIndex}`,
                name: `${formatTableName(ord.table)} - ${it.product?.name || it.name || 'Món ăn'}`,
                detail: `Số lượng: x${it.quantity || 1} • Xong lúc ${timeStr}`
              });
            });
          }
        });

        // 3. Tính toán thống kê
        const pendingCount = pendingTickets.filter(ticket => ticket.status === 'PENDING').length;
        const cookingCount = pendingTickets
          .filter(ticket => ticket.status === 'COOKING')
          .reduce((total, ticket) => total + ticket.items.reduce((sum, item) => sum + Number(item.quantity || 1), 0), 0);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const todayDoneCount = allOrders
          .filter(order => order.status === 'COMPLETED' && new Date(order.completedAt || order.cdate || 0) >= today)
          .reduce((total, order) => total + (order.items || []).reduce((sum, item) => sum + Number(item.quantity || 1), 0), 0);

        this.setState(previous => ({
          pendingTickets,
          completedItems,
          stats: {
            ...previous.stats,
            pendingCount,
            cookingCount,
            todayDoneCount
          }
        }));
      }
    })
    .catch(err => console.error("Lỗi tải dữ liệu bếp thật:", err));
  }

  // Xử lý khi bếp bấm "Hoàn thành & Chuyển Phục Vụ"
  handleCompleteTicket = async (orderId) => {
    const token = localStorage.getItem('token');
    try {
      const response = await axios.put(`/api/admin/orders/status/${orderId}`, { status: 'COMPLETED' }, {
        headers: { 'x-access-token': token }
      });
      if (response.data) {
        this.showToast('Đơn đã hoàn thành và được chuyển đến nhân viên phục vụ.');
        this.fetchRealKitchenData();
      }
    } catch (error) {
      this.showToast(error.response?.data?.message || 'Không thể cập nhật đơn hàng. Vui lòng thử lại.', 'error');
    }
  }

  handleStartTicket = async (orderId) => {
    const token = localStorage.getItem('token');
    try {
      const response = await axios.put(`/api/admin/orders/status/${orderId}`, { status: 'COOKING' }, {
        headers: { 'x-access-token': token }
      });
      if (response.data) {
        this.showToast('Bếp đã nhận đơn và bắt đầu chế biến.');
        this.fetchRealKitchenData();
      }
    } catch (error) {
      this.showToast(error.response?.data?.message || 'Không thể nhận đơn. Vui lòng thử lại.', 'error');
    }
  }

  render() {
    const { pendingTickets, completedItems, stats, toast } = this.state;

    return (
      <div className="kitchen-container">
        <div className="kitchen-title">Màn hình bếp</div>

        {/* 4 Thẻ thống kê tổng quan */}
        <div className="kitchen-stats">
          <div className="k-stat-card">
            <div className="k-stat-label">Đơn chờ bếp nhận</div>
            <div className="k-stat-value highlight">{stats.pendingCount} Phiếu</div>
          </div>
          <div className="k-stat-card">
            <div className="k-stat-label">Món đang chế biến</div>
            <div className="k-stat-value">{stats.cookingCount} Món</div>
          </div>
          <div className="k-stat-card">
            <div className="k-stat-label">Đã xong trong ngày</div>
            <div className="k-stat-value">{stats.todayDoneCount} Món</div>
          </div>
          <div className="k-stat-card">
            <div className="k-stat-label">Thời gian trung bình</div>
            <div className="k-stat-value">{stats.avgTime}</div>
          </div>
        </div>

        {/* Khu vực chính chia 2 cột */}
        <div className="kitchen-content">
          {/* Cột trái: Phiếu gọi món đang chờ chế biến từ DB */}
          <div className="cooking-queue-section">
            <div className="section-header">
              <span>Đơn mới &amp; đang chế biến</span>
              <span className="sub-note">Dữ liệu thực tế từ khách hàng quét mã</span>
            </div>

            <div className="ticket-grid">
              {pendingTickets.length > 0 ? pendingTickets.map((ticket) => (
                <div key={ticket.id} className={`ticket-card${ticket.isOverdue ? ' overdue' : ''}`}>
                  <div>
                    <div className="ticket-header">
                      <span className="table-title">{ticket.tableName}</span>
                      <span className={`time-badge ${ticket.urgency}`}>{ticket.timeAgo}</span>
                    </div>
                    <div className={`kitchen-ticket-status ${ticket.status === 'PENDING' ? 'waiting' : 'in-progress'}`}>
                      {ticket.status === 'PENDING' ? 'Chờ bếp nhận' : 'Đang chế biến'}
                    </div>

                    <div className="item-list">
                      {ticket.items.map((item, idx) => (
                        <div key={idx} className="order-item-row">
                          <span><b>x{item.quantity}</b> {item.name}</span>
                          {item.note && <span className="item-note">({item.note})</span>}
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    className="btn-complete"
                    onClick={() => ticket.status === 'PENDING'
                      ? this.handleStartTicket(ticket.id)
                      : this.handleCompleteTicket(ticket.id)}
                  >
                    {ticket.status === 'PENDING' ? 'Nhận đơn · Bắt đầu chế biến' : 'Hoàn thành món'}
                  </button>
                </div>
              )) : <div className="no-data">Hiện không có phiếu gọi món nào đang chờ trong hệ thống.</div>}
            </div>
          </div>

          {/* Cột phải: Món vừa ra bếp từ DB */}
          <div className="completed-history-section">
            <div className="section-header">
              <span>Món Vừa Ra Bếp · 2 Giờ Gần Nhất</span>
            </div>

            <div className="history-list">
              {completedItems.length > 0 ? completedItems.map((item) => (
                <div key={item.id} className="history-card">
                  <div className="history-info">
                    <div className="item-name">{item.name}</div>
                    <div className="item-detail">{item.detail}</div>
                  </div>
                  <span className="status-badge-done">Đã Ra Bàn</span>
                </div>
              )) : <div className="no-data">Chưa có món nào hoàn thành gần đây.</div>}
            </div>
          </div>
        </div>
        <ToastNotificationComponent
          message={toast?.message}
          type={toast?.type}
          onDismiss={() => this.setState({ toast: null })}
        />
      </div>
    );
  }
}

export default KitchenComponent;
