import React, { Component } from 'react';
import { NavLink } from 'react-router-dom';
import MyContext from '../contexts/MyContext';
import '../css/MenuComponent.css';
import restaurantLogo from '../assets/LogoVanLang.png';

const roleLabels = {
  admin: 'Quản trị viên',
  receptionist: 'Lễ tân',
  kitchen: 'Bếp',
  customer: 'Khách hàng'
};

const adminLinks = [
  ['/admin/report', 'Tổng quan', '◫'],
  ['/admin/category', 'Danh mục', '▦'],
  ['/admin/product', 'Thực đơn', '☷'],
  ['/admin/order', 'Đơn hàng', '▤'],
  ['/admin/customer', 'Khách hàng', '♙'],
  ['/admin/voucher', 'Ưu đãi', '◇']
];

const kitchenLinks = [
  ['/admin/kitchen', 'Đơn bếp', '▤'],
  ['/admin/kitchen/menu', 'Tình trạng món', '◉']
];

const receptionistLinks = [
  ['/admin/reception', 'Quầy lễ tân', '▦'],
  ['/admin/reception/customers', 'Tài khoản khách', '♙']
];

class Menu extends Component {
  static contextType = MyContext;

  constructor(props) {
    super(props);
    this.state = { mobileOpen: false, collapsedAfterClick: false };
  }

  render() {
    const { role, username, signOut } = this.context;
    const { mobileOpen, collapsedAfterClick } = this.state;
    const links = role === 'admin' ? adminLinks : role === 'kitchen' ? kitchenLinks : role === 'receptionist' ? receptionistLinks : [];
    const navClasses = ['admin-navbar', mobileOpen && 'mobile-open', collapsedAfterClick && 'collapsed-after-navigation'].filter(Boolean).join(' ');

    return (
      <aside className={navClasses} onMouseLeave={() => this.setState({ collapsedAfterClick: false })}>
        <div className="admin-navbar-brand">
          <img className="brand-mark" src={restaurantLogo} alt="" />
          <span><strong>Văn Lang</strong><small>NHÀ HÀNG · QUẢN LÝ</small></span>
        </div>
        <button
          className="nav-reveal-toggle"
          type="button"
          aria-label={mobileOpen ? 'Thu gọn điều hướng' : 'Mở điều hướng'}
          aria-expanded={mobileOpen}
          onClick={() => this.setState(({ mobileOpen: isOpen }) => ({ mobileOpen: !isOpen }))}
        >
          <span aria-hidden="true">{mobileOpen ? '×' : '☰'}</span>
        </button>
        <div className="sidebar-section-label">KHÔNG GIAN LÀM VIỆC</div>
        <nav className="admin-navbar-links" aria-label="Điều hướng chính">
          {links.map(([path, label, icon]) => (
            <NavLink
              key={path}
              to={path}
              title={label}
              aria-label={label}
              end={path === '/admin/kitchen' || path === '/admin/reception'}
              onClick={(event) => {
                const pointerNavigation = event.detail > 0;
                this.setState({
                  mobileOpen: false,
                  collapsedAfterClick: pointerNavigation && window.matchMedia('(hover: hover) and (min-width: 621px)').matches
                });
                if (pointerNavigation) event.currentTarget.blur();
              }}
              className={({ isActive }) => isActive ? 'admin-nav-item active' : 'admin-nav-item'}
            >
              <span className="nav-icon" aria-hidden="true">{icon}</span><span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="admin-navbar-user">
          <span className="user-avatar">{(username || 'U').slice(0, 1).toUpperCase()}</span>
          <span className="user-details"><b>{username || 'Người dùng'}</b><small>{roleLabels[role] || 'Tài khoản'}</small></span>
          <button className="btn-logout" onClick={signOut} type="button" aria-label="Đăng xuất" title="Đăng xuất">↗</button>
        </div>
      </aside>
    );
  }
}

export default Menu;
