import React, { Component } from 'react';
import axios from 'axios';
import MyContext from '../contexts/MyContext';
import '../css/CustomerComponent.css';
import ToastNotificationComponent from './ToastNotificationComponent';

const roleLabels = {
  admin: 'Quản trị viên',
  receptionist: 'Lễ tân',
  kitchen: 'Bếp',
  customer: 'Khách hàng'
};

class Customer extends Component {
  static contextType = MyContext;

  constructor(props) {
    super(props);
    this.state = {
      accounts: [],
      page: 1,
      pages: 1,
      total: 0,
      roleFilter: 'ALL',
      searchTerm: '',
      loading: true,
      updatingAccountId: '',
      toast: null
    };
  }

  componentDidMount() {
    this.fetchAccounts();
  }

  componentWillUnmount() {
    clearTimeout(this.toastTimer);
    clearTimeout(this.filterTimer);
  }

  fetchAccounts = async () => {
    const { page, roleFilter, searchTerm } = this.state;
    const requestId = (this.requestId || 0) + 1;
    this.requestId = requestId;
    this.setState({ loading: true });
    try {
      const response = await axios.get('/api/admin/accounts', {
        headers: { 'x-access-token': this.context.token },
        params: { page, limit: 20, role: roleFilter, search: searchTerm }
      });
      if (requestId !== this.requestId) return;
      const pages = Number(response.data?.pages || 1);
      if (page > pages) {
        this.setState({ page: pages }, this.fetchAccounts);
        return;
      }
      this.setState({
        accounts: Array.isArray(response.data?.accounts) ? response.data.accounts : [],
        total: Number(response.data?.total || 0),
        pages,
        loading: false
      });
    } catch (error) {
      if (requestId !== this.requestId) return;
      this.setState({ loading: false });
      this.showToast(error.response?.data?.message || 'Không thể tải danh sách tài khoản.', 'error');
    }
  };

  updateFilters = (updates) => {
    this.setState(state => ({ ...updates, page: 1 }), () => {
      clearTimeout(this.filterTimer);
      this.filterTimer = setTimeout(this.fetchAccounts, 250);
    });
  };

  showToast = (message, type = 'success') => {
    clearTimeout(this.toastTimer);
    this.setState({ toast: { message, type } });
    this.toastTimer = setTimeout(() => this.setState({ toast: null }), 4000);
  };

  changeRole = async (account, role) => {
    if (role === account.role) return;
    const updatingAccountId = `${account.accountType}-${account._id}`;
    this.setState({ updatingAccountId });
    try {
      await axios.put(`/api/admin/accounts/${account.accountType}/${account._id}/role`, { role }, {
        headers: { 'x-access-token': this.context.token }
      });
      await this.fetchAccounts();
      this.showToast(`Đã đổi quyền thành ${roleLabels[role]}. Phiên đăng nhập cũ đã bị thu hồi.`);
    } catch (error) {
      this.showToast(error.response?.data?.message || 'Không thể cập nhật quyền tài khoản.', 'error');
      this.fetchAccounts();
    } finally {
      this.setState({ updatingAccountId: '' });
    }
  };

  goToPage = (page) => this.setState({ page }, this.fetchAccounts);

  render() {
    const { accounts, page, pages, total, roleFilter, searchTerm, loading, updatingAccountId, toast } = this.state;
    const firstAccount = total ? ((page - 1) * 20) + 1 : 0;
    const lastAccount = Math.min(page * 20, total);

    return (
      <div className="accounts-container">
        <div className="accounts-heading">
          <div>
            <span className="accounts-eyebrow">QUẢN LÝ NGƯỜI DÙNG</span>
            <h1 className="customer-title">Tài khoản</h1>
            <p>Danh sách tài khoản khách hàng và nhân viên, kèm quyền đang được cấp.</p>
          </div>
          <div className="accounts-total"><strong>{total}</strong><span>tài khoản</span></div>
        </div>

        <section className="accounts-toolbar" aria-label="Lọc tài khoản">
          <label className="accounts-search">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              placeholder="Tìm tên, tên đăng nhập, số điện thoại hoặc email"
              value={searchTerm}
              onChange={event => this.updateFilters({ searchTerm: event.target.value })}
            />
          </label>
          <label className="accounts-role-filter">
            <span>Quyền</span>
            <select value={roleFilter} onChange={event => this.updateFilters({ roleFilter: event.target.value })}>
              <option value="ALL">Tất cả quyền</option>
              <option value="customer">Khách hàng</option>
              <option value="admin">Quản trị viên</option>
              <option value="receptionist">Lễ tân</option>
              <option value="kitchen">Bếp</option>
            </select>
          </label>
        </section>

        <section className="accounts-table-card" aria-label="Danh sách tài khoản">
          <div className="accounts-table-scroll">
            <table className="accounts-table">
              <thead>
                <tr>
                  <th>Tài khoản</th>
                  <th>Liên hệ</th>
                  <th>Loại tài khoản</th>
                  <th>Trạng thái</th>
                  <th>Ngày tạo</th>
                  <th>Quyền</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td className="accounts-empty" colSpan="6">Đang tải danh sách tài khoản…</td></tr>
                ) : accounts.length === 0 ? (
                  <tr><td className="accounts-empty" colSpan="6">Không tìm thấy tài khoản phù hợp.</td></tr>
                ) : accounts.map(account => {
                  const displayName = account.name || account.username || account.phone || 'Chưa cập nhật tên';
                  const accountKey = `${account.accountType}-${account._id}`;
                  const isCurrentUser = String(account.username || account.phone || '').toLocaleLowerCase('vi') ===
                    String(this.context.username || '').toLocaleLowerCase('vi');
                  return (
                    <tr key={accountKey}>
                      <td>
                        <div className="accounts-person">
                          <span className={`accounts-avatar ${account.role === 'admin' ? 'is-admin' : ''}`}>{displayName.slice(0, 1).toUpperCase()}</span>
                          <span><strong>{displayName}</strong><small>{account.username || 'Chưa có tên đăng nhập'}{isCurrentUser ? ' · Bạn' : ''}</small></span>
                        </div>
                      </td>
                      <td><span>{account.phone || '—'}</span><small className="accounts-email">{account.email || ''}</small></td>
                      <td><span className={`accounts-kind ${account.accountKind === 'staff' ? 'staff' : ''}`}>{account.accountKind === 'staff' ? 'Nhân viên' : 'Khách hàng'}</span></td>
                      <td><span className={`accounts-status ${Number(account.active) === 0 ? 'locked' : ''}`}>{Number(account.active) === 0 ? 'Đã khóa' : 'Đang hoạt động'}</span></td>
                      <td>{account.cdate ? new Date(account.cdate).toLocaleDateString('vi-VN') : '—'}</td>
                      <td>
                        <select
                          className="accounts-role-select"
                          aria-label={`Quyền của ${displayName}`}
                          value={account.role}
                          disabled={isCurrentUser || Number(account.active) === 0 || updatingAccountId === accountKey}
                          onChange={event => this.changeRole(account, event.target.value)}
                        >
                          <option value="customer">Khách hàng</option>
                          <option value="admin">Quản trị viên</option>
                          <option value="receptionist">Lễ tân</option>
                          <option value="kitchen">Bếp</option>
                        </select>
                        {updatingAccountId === accountKey && <small className="accounts-saving">Đang lưu…</small>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <footer className="accounts-pagination">
            <span>{total ? `Hiển thị ${firstAccount}–${lastAccount} / ${total} tài khoản` : 'Không có tài khoản'}</span>
            <div>
              <button type="button" disabled={page <= 1 || loading} onClick={() => this.goToPage(page - 1)}>Trước</button>
              <strong>Trang {page} / {pages}</strong>
              <button type="button" disabled={page >= pages || loading} onClick={() => this.goToPage(page + 1)}>Sau</button>
            </div>
          </footer>
        </section>
        <ToastNotificationComponent message={toast?.message} type={toast?.type} onDismiss={() => this.setState({ toast: null })} />
      </div>
    );
  }
}

export default Customer;
