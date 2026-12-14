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
const tierLabels = {
  DIAMOND: 'Kim cương',
  GOLD: 'Vàng',
  SILVER: 'Bạc',
  BRONZE: 'Đồng'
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
      tierFilter: 'ALL',
      searchTerm: '',
      summary: { total: 0, newThisMonth: 0, vip: 0, totalPoints: 0, tiers: {} },
      loading: true,
      updatingAccountId: '',
      toast: null,
      // Chi tiết & chỉnh sửa tài khoản
      selectedAccount: null,
      isEditing: false,
      savingDetail: false,
      isResettingPassword: false,
      savingPassword: false,
      confirmDelete: false,
      deletingAccount: false,
      editForm: {
        name: '',
        phone: '',
        email: '',
        address: '',
        active: 1
      }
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
    const { page, roleFilter, tierFilter, searchTerm } = this.state;
    const requestId = (this.requestId || 0) + 1;
    this.requestId = requestId;
    this.setState({ loading: true });
    try {
      const response = await axios.get('/api/admin/accounts', {
        headers: { 'x-access-token': this.context.token },
        params: { page, limit: 20, role: roleFilter, tier: tierFilter, search: searchTerm }
      });
      if (requestId !== this.requestId) return;
      const pages = Number(response.data?.pages || 1);
      if (page > pages) {
        this.setState({ page: pages }, this.fetchAccounts);
        return;
      }
      const nextAccounts = Array.isArray(response.data?.accounts) ? response.data.accounts : [];
      this.setState(prevState => {
        // Đồng bộ lại selectedAccount nếu đang mở
        let updatedSelected = prevState.selectedAccount;
        if (updatedSelected) {
          const found = nextAccounts.find(
            acc => acc._id === updatedSelected._id && acc.accountType === updatedSelected.accountType
          );
          if (found) updatedSelected = found;
        }
        return {
          accounts: nextAccounts,
          total: Number(response.data?.total || 0),
          pages,
          summary: response.data?.summary || { total: 0, newThisMonth: 0, vip: 0, totalPoints: 0, tiers: {} },
          selectedAccount: updatedSelected,
          loading: false
        };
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

  openAccountDetail = (account, startEditing = false) => {
    this.setState({
      selectedAccount: account,
      isEditing: startEditing,
      isResettingPassword: false,
      confirmDelete: false,
      deletingAccount: false,
      editForm: {
        name: account.name || '',
        phone: account.phone || '',
        email: account.email || '',
        address: account.address || '',
        active: Number(account.active) === 0 ? 0 : 1
      }
    });
  };

  closeAccountDetail = () => {
    if (this.state.savingPassword) return;
    this.setState({
      selectedAccount: null,
      isEditing: false,
      isResettingPassword: false
    });
  };

  saveCustomerPassword = async (event) => {
    event.preventDefault();
    const { selectedAccount, savingPassword } = this.state;
    if (savingPassword || selectedAccount?.accountKind !== 'customer') return;

    const fields = new FormData(event.currentTarget);
    const password = fields.get('password');
    if (password !== fields.get('confirmPassword')) {
      this.showToast('Mật khẩu nhập lại không khớp.', 'error');
      return;
    }

    this.setState({ savingPassword: true });
    try {
      await axios.put(`/api/admin/accounts/customer/${selectedAccount._id}/password`, { password }, {
        headers: { 'x-access-token': this.context.token }
      });
      this.setState({ isResettingPassword: false });
      this.showToast('Đã đặt mật khẩu mới. Khách cần đăng nhập lại.');
    } catch (error) {
      this.showToast(error.response?.data?.message || 'Không thể đặt lại mật khẩu.', 'error');
    } finally {
      this.setState({ savingPassword: false });
    }
  };

  handleEditChange = (field, value) => {
    this.setState(prev => ({
      editForm: {
        ...prev.editForm,
        [field]: value
      }
    }));
  };

  saveAccountDetail = async (event) => {
    event.preventDefault();
    const { selectedAccount, editForm } = this.state;
    if (!selectedAccount) return;

    this.setState({ savingDetail: true });
    try {
      const payload = {
        name: editForm.name.trim(),
        phone: editForm.phone.trim(),
        email: editForm.email.trim(),
        address: editForm.address.trim(),
        active: Number(editForm.active)
      };

      const res = await axios.put(
        `/api/admin/accounts/${selectedAccount.accountType}/${selectedAccount._id}`,
        payload,
        { headers: { 'x-access-token': this.context.token } }
      );

      const updated = res.data?.account ? { ...selectedAccount, ...res.data.account } : { ...selectedAccount, ...payload };
      this.setState({
        selectedAccount: updated,
        isEditing: false,
        savingDetail: false
      });
      await this.fetchAccounts();
      this.showToast('Đã cập nhật thông tin tài khoản thành công.');
    } catch (error) {
      this.setState({ savingDetail: false });
      this.showToast(error.response?.data?.message || 'Không thể lưu thông tin tài khoản.', 'error');
    }
  };
deleteAccount = async () => {
  const { selectedAccount } = this.state;
  if (!selectedAccount) return;

  this.setState({ deletingAccount: true });
  try {
    await axios.delete(
      `/api/admin/accounts/${selectedAccount.accountType}/${selectedAccount._id}`,
      { headers: { 'x-access-token': this.context.token } }
    );
    this.setState({
      selectedAccount: null,
      isEditing: false,
      confirmDelete: false,
      deletingAccount: false
    });
    await this.fetchAccounts();
    this.showToast('Đã xóa tài khoản thành công.');
  } catch (error) {
    this.setState({ deletingAccount: false, confirmDelete: false });
    this.showToast(error.response?.data?.message || 'Không thể xóa tài khoản.', 'error');
  }
};
  goToPage = (page) => this.setState({ page }, this.fetchAccounts);

  isSelfAccount = (account) => {
    if (!account) return false;
    return String(account.username || account.phone || '').toLocaleLowerCase('vi') ===
      String(this.context.username || '').toLocaleLowerCase('vi');
  };

  render() {
    const {
      accounts, page, pages, total, roleFilter, tierFilter, searchTerm,
      summary, loading, updatingAccountId, toast,
      selectedAccount, isEditing, savingDetail, isResettingPassword, savingPassword,
      confirmDelete, deletingAccount, editForm
    } = this.state;

    const tiers = summary.tiers || {};
    const firstAccount = total ? ((page - 1) * 20) + 1 : 0;
    const lastAccount = Math.min(page * 20, total);
    const isSelectedSelf = this.isSelfAccount(selectedAccount);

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

        <section className="accounts-membership-stats" aria-label="Thống kê hạng thành viên">
          <article className="accounts-member-stat"><span>Tổng thành viên</span><strong>{Number(summary.total || 0).toLocaleString('vi-VN')}</strong></article>
          <article className="accounts-member-stat"><span>Khách mới tháng này</span><strong>{Number(summary.newThisMonth || 0).toLocaleString('vi-VN')}</strong></article>
          <article className="accounts-member-stat accounts-member-stat-vip"><span>Thành viên VIP</span><strong>{Number(summary.vip || 0).toLocaleString('vi-VN')}</strong></article>
          <article className="accounts-member-stat accounts-member-stat-points"><span>Điểm thưởng tháng này</span><strong>{Number(summary.totalPoints || 0).toLocaleString('vi-VN')} P</strong></article>
        </section>

        <section className="accounts-tier-filter" aria-label="Lọc theo hạng thành viên">
          <span className="accounts-tier-filter-title">Hạng thành viên</span>
          <div className="accounts-tier-buttons">
            <button type="button" className={tierFilter === 'ALL' ? 'active' : ''} aria-pressed={tierFilter === 'ALL'} onClick={() => this.updateFilters({ tierFilter: 'ALL' })}>
              Tất cả <b>{Number(summary.total || 0)}</b>
            </button>
            {['DIAMOND', 'GOLD', 'SILVER', 'BRONZE'].map(tier => (
              <button type="button" className={tierFilter === tier ? 'active' : ''} aria-pressed={tierFilter === tier} key={tier} onClick={() => this.updateFilters({ tierFilter: tier })}>
                {tierLabels[tier]} <b>{Number(tiers[tier] || 0)}</b>
              </button>
            ))}
          </div>
        </section>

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
                  <th>Hạng thành viên</th>
                  <th>Trạng thái</th>
                  <th>Ngày tạo</th>
                  <th>Quyền</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr><td className="accounts-empty" colSpan="8">Đang tải danh sách tài khoản…</td></tr>
                ) : accounts.length === 0 ? (
                  <tr><td className="accounts-empty" colSpan="8">Không tìm thấy tài khoản phù hợp.</td></tr>
                ) : accounts.map(account => {
                  const displayName = account.name || account.username || account.phone || 'Chưa cập nhật tên';
                  const accountKey = `${account.accountType}-${account._id}`;
                  const isCurrentUser = this.isSelfAccount(account);
                  const isSelected = selectedAccount &&
                    selectedAccount._id === account._id &&
                    selectedAccount.accountType === account.accountType;

                  return (
                    <tr
                      key={accountKey}
                      className={`accounts-row-clickable ${isSelected ? 'is-selected' : ''}`}
                      onClick={() => this.openAccountDetail(account, false)}
                    >
                      <td>
                        <div className="accounts-person">
                          <span className={`accounts-avatar ${account.role === 'admin' ? 'is-admin' : ''}`}>{displayName.slice(0, 1).toUpperCase()}</span>
                          <span><strong>{displayName}</strong><small>{account.username || 'Chưa có tên đăng nhập'}{isCurrentUser ? ' · Bạn' : ''}</small></span>
                        </div>
                      </td>
                      <td><span>{account.phone || '—'}</span><small className="accounts-email">{account.email || ''}</small></td>
                      <td><span className={`accounts-kind ${account.accountKind === 'staff' ? 'staff' : ''}`}>{account.accountKind === 'staff' ? 'Nhân viên' : 'Khách hàng'}</span></td>
                      <td>{account.accountKind === 'customer' && account.membershipTier
                        ? <span className={`accounts-tier-badge tier-${String(account.membershipTier).toLowerCase()}`}>{tierLabels[account.membershipTier] || account.membershipTier}</span>
                        : <span className="accounts-no-tier">—</span>}</td>
                      <td><span className={`accounts-status ${Number(account.active) === 0 ? 'locked' : ''}`}>{Number(account.active) === 0 ? 'Đã khóa' : 'Đang hoạt động'}</span></td>
                      <td>{account.cdate ? new Date(account.cdate).toLocaleDateString('vi-VN') : '—'}</td>
                      <td onClick={e => e.stopPropagation()}>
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
                      <td onClick={e => e.stopPropagation()}>
                        <div className="accounts-row-actions">
                          <button
                            type="button"
                            className="accounts-btn-detail"
                            onClick={() => this.openAccountDetail(account, false)}
                          >
                            Chi tiết
                          </button>
                          <button
                            type="button"
                            className="accounts-btn-edit"
                            onClick={() => this.openAccountDetail(account, true)}
                          >
                            Sửa
                          </button>
                        </div>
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

        {/* Modal / Panel Chi tiết & Chỉnh sửa tài khoản */}
        {selectedAccount && (
          <div className="accounts-detail-backdrop" onClick={this.closeAccountDetail}>
            <div className="accounts-detail-modal" role="dialog" aria-modal="true" aria-labelledby="account-detail-title" onClick={e => e.stopPropagation()}>
              <div className="accounts-detail-header">
                <div>
                  <span className="accounts-eyebrow">
                    {selectedAccount.accountKind === 'staff' ? 'HỒ SƠ NHÂN VIÊN' : 'HỒ SƠ KHÁCH HÀNG'}
                  </span>
                  <h2 id="account-detail-title">{selectedAccount.name || selectedAccount.username || selectedAccount.phone || 'Chi tiết tài khoản'}</h2>
                </div>
                <button type="button" className="accounts-detail-close" onClick={this.closeAccountDetail} disabled={savingPassword} aria-label="Đóng">×</button>
              </div>

              {isResettingPassword ? (
                <form className="accounts-detail-form" onSubmit={this.saveCustomerPassword}>
                  <div className="accounts-detail-grid">
                    <div className="accounts-detail-item accounts-detail-full">
                      <span>Tên đăng nhập</span>
                      <strong>{selectedAccount.username || 'Chưa có'}</strong>
                    </div>
                    <label className="accounts-form-field">
                      <span>Mật khẩu mới</span>
                      <input name="password" type="password" autoComplete="new-password" required
                        minLength={6} maxLength={128} placeholder="Ít nhất 6 ký tự" disabled={savingPassword} />
                    </label>
                    <label className="accounts-form-field">
                      <span>Nhập lại mật khẩu mới</span>
                      <input name="confirmPassword" type="password" autoComplete="new-password" required
                        maxLength={128} disabled={savingPassword} />
                    </label>
                  </div>
                  <div className="accounts-detail-footer">
                    <button type="button" className="accounts-btn-secondary" disabled={savingPassword}
                      onClick={() => this.setState({ isResettingPassword: false })}>Hủy</button>
                    <button type="submit" className="accounts-btn-primary" disabled={savingPassword}>
                      {savingPassword ? 'Đang lưu…' : 'Lưu mật khẩu mới'}
                    </button>
                  </div>
                </form>
              ) : !isEditing ? (
                <div className="accounts-detail-body">
                  <div className="accounts-detail-grid">
                    <div className="accounts-detail-item">
                      <span>Họ và tên</span>
                      <strong>{selectedAccount.name || 'Chưa cập nhật'}</strong>
                    </div>
                    <div className="accounts-detail-item">
                      <span>Tên đăng nhập</span>
                      <strong>{selectedAccount.username || 'Chưa có'}</strong>
                    </div>
                    <div className="accounts-detail-item">
                      <span>Số điện thoại</span>
                      <strong>{selectedAccount.phone || 'Chưa cập nhật'}</strong>
                    </div>
                    <div className="accounts-detail-item">
                      <span>Email</span>
                      <strong>{selectedAccount.email || 'Chưa cập nhật'}</strong>
                    </div>
                    <div className="accounts-detail-item accounts-detail-full">
                      <span>Địa chỉ</span>
                      <strong>{selectedAccount.address || 'Chưa cập nhật'}</strong>
                    </div>
                    <div className="accounts-detail-item">
                      <span>Loại tài khoản / Quyền</span>
                      <strong>
                        {selectedAccount.accountKind === 'staff' ? 'Nhân viên' : 'Khách hàng'} · {roleLabels[selectedAccount.role] || selectedAccount.role}
                      </strong>
                    </div>
                    <div className="accounts-detail-item">
                      <span>Trạng thái</span>
                      <strong className={Number(selectedAccount.active) === 0 ? 'text-danger' : 'text-success'}>
                        {Number(selectedAccount.active) === 0 ? 'Đã khóa' : 'Đang hoạt động'}
                      </strong>
                    </div>
                    {selectedAccount.accountKind === 'customer' && (
                      <>
                        <div className="accounts-detail-item">
                          <span>Hạng thành viên</span>
                          <strong>{tierLabels[selectedAccount.membershipTier] || selectedAccount.membershipTier || 'Đồng'}</strong>
                        </div>
                        <div className="accounts-detail-item">
                          <span>Điểm tích lũy</span>
                          <strong>{Number(selectedAccount.points || 0).toLocaleString('vi-VN')} P</strong>
                        </div>
                      </>
                    )}
                    <div className="accounts-detail-item">
                      <span>Ngày tạo tài khoản</span>
                      <strong>{selectedAccount.cdate ? new Date(selectedAccount.cdate).toLocaleString('vi-VN') : '—'}</strong>
                    </div>
                    <div className="accounts-detail-item">
                      <span>Mã định danh (ID)</span>
                      <code>{selectedAccount._id}</code>
                    </div>
                  </div>

                  <div className="accounts-detail-footer accounts-detail-footer-split">
  <div>
    {!isSelectedSelf && !confirmDelete && (
      <button
        type="button"
        className="accounts-btn-danger-outline"
        onClick={() => this.setState({ confirmDelete: true })}
      >
        Xóa tài khoản
      </button>
    )}
    {!isSelectedSelf && confirmDelete && (
      <div className="accounts-delete-confirm">
        <span>Xác nhận xóa vĩnh viễn?</span>
        <button
          type="button"
          className="accounts-btn-danger"
          disabled={deletingAccount}
          onClick={this.deleteAccount}
        >
          {deletingAccount ? 'Đang xóa...' : 'Xóa ngay'}
        </button>
        <button
          type="button"
          className="accounts-btn-secondary"
          disabled={deletingAccount}
          onClick={() => this.setState({ confirmDelete: false })}
        >
          Hủy
        </button>
      </div>
    )}
  </div>

  <div className="accounts-footer-right">
    <button type="button" className="accounts-btn-secondary" onClick={this.closeAccountDetail}>Đóng</button>
    {selectedAccount.accountKind === 'customer' && (
      <button type="button" className="accounts-btn-secondary" onClick={() => this.setState({ isResettingPassword: true, confirmDelete: false })}>
        Đặt lại mật khẩu
      </button>
    )}
    <button type="button" className="accounts-btn-primary" onClick={() => this.openAccountDetail(selectedAccount, true)}>
      Chỉnh sửa thông tin
    </button>
  </div>
</div>
                </div>
              ) : (
                <form className="accounts-detail-form" onSubmit={this.saveAccountDetail}>
                  <div className="accounts-detail-grid">
                    <label className="accounts-form-field">
                      <span>Họ và tên</span>
                      <input
                        type="text"
                        value={editForm.name}
                        placeholder="Nhập họ tên"
                        onChange={e => this.handleEditChange('name', e.target.value)}
                      />
                    </label>
                    <label className="accounts-form-field">
                      <span>Tên đăng nhập (không đổi)</span>
                      <input type="text" value={selectedAccount.username || ''} disabled />
                    </label>
                    <label className="accounts-form-field">
                      <span>Số điện thoại</span>
                      <input
                        type="text"
                        value={editForm.phone}
                        placeholder="Nhập số điện thoại"
                        onChange={e => this.handleEditChange('phone', e.target.value)}
                      />
                    </label>
                    <label className="accounts-form-field">
                      <span>Email</span>
                      <input
                        type="email"
                        value={editForm.email}
                        placeholder="Nhập email"
                        onChange={e => this.handleEditChange('email', e.target.value)}
                      />
                    </label>
                    <label className="accounts-form-field accounts-detail-full">
                      <span>Địa chỉ</span>
                      <input
                        type="text"
                        value={editForm.address}
                        placeholder="Nhập địa chỉ"
                        onChange={e => this.handleEditChange('address', e.target.value)}
                      />
                    </label>
                    <label className="accounts-form-field">
                      <span>Trạng thái tài khoản</span>
                      <select
                        value={editForm.active}
                        disabled={isSelectedSelf}
                        onChange={e => this.handleEditChange('active', Number(e.target.value))}
                      >
                        <option value={1}>Đang hoạt động</option>
                        <option value={0}>Khóa tài khoản</option>
                      </select>
                      {isSelectedSelf && <small>Không thể tự khóa tài khoản đang đăng nhập.</small>}
                    </label>
                  </div>

                  <div className="accounts-detail-footer">
                    <button
                      type="button"
                      className="accounts-btn-secondary"
                      disabled={savingDetail}
                      onClick={() => this.setState({ isEditing: false })}
                    >
                      Hủy
                    </button>
                    <button type="submit" className="accounts-btn-primary" disabled={savingDetail}>
                      {savingDetail ? 'Đang lưu...' : 'Lưu thay đổi'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}

        <ToastNotificationComponent message={toast?.message} type={toast?.type} onDismiss={() => this.setState({ toast: null })} />
      </div>
    );
  }
}

export default Customer;
