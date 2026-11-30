import React, { useContext, useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import MyContext from '../contexts/MyContext';
import '../css/MenuComponent.css';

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
  ['/admin/customer', 'Tài khoản', '♙'],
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

function Menu() {
  const { role, username, signOut } = useContext(MyContext);
  const [mobileOpen, setMobileOpen] = useState(false);
  const toggleRef = useRef(null);
  const closeRef = useRef(null);
  const links = role === 'admin' ? adminLinks : role === 'kitchen' ? kitchenLinks : role === 'receptionist' ? receptionistLinks : [];

  useEffect(() => {
    if (mobileOpen) closeRef.current?.focus({ preventScroll: true });
  }, [mobileOpen]);

  const closeMenu = () => {
    if (mobileOpen) {
      setMobileOpen(false);
      toggleRef.current?.focus({ preventScroll: true });
    }
  };

  const handleDrawerKey = (event) => {
    if (!mobileOpen || !closeRef.current?.getClientRects().length) return;
    if (event.key === 'Escape') closeMenu();
    if (event.key !== 'Tab') return;
    const buttons = event.currentTarget.querySelectorAll('a, button');
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };

  return (
    <div className={`workspace-navigation ${mobileOpen ? 'mobile-open' : ''}`}>
      <header className="workspace-mobile-bar">
        <button
          ref={toggleRef}
          className="nav-reveal-toggle"
          type="button"
          aria-label="Mở điều hướng"
          aria-expanded={mobileOpen}
          aria-controls="workspace-sidebar"
          onClick={() => setMobileOpen(true)}
        >
          <span aria-hidden="true">☰</span>
        </button>
        <span className="restaurant-symbol" aria-hidden="true" />
        <strong>Nhà hàng Văn Lang</strong>
      </header>
      <div className="nav-scrim" aria-hidden="true" onClick={closeMenu} />
      <aside id="workspace-sidebar" className="admin-navbar" aria-label="Điều hướng nhân viên" onKeyDown={handleDrawerKey}>
        <div className="admin-navbar-brand">
          <span className="restaurant-symbol" aria-hidden="true" />
          <strong className="nav-label">Nhà hàng Văn Lang</strong>
        </div>
        <button
          ref={closeRef}
          className="nav-close-toggle"
          type="button"
          aria-label="Đóng điều hướng"
          onClick={closeMenu}
        >
          <span aria-hidden="true">×</span>
        </button>
        <nav className="admin-navbar-links" aria-label="Điều hướng chính">
          {links.map(([path, label, icon]) => (
            <NavLink
              key={path}
              to={path}
              title={label}
              aria-label={label}
              end={path === '/admin/kitchen' || path === '/admin/reception'}
              onClick={closeMenu}
              className={({ isActive }) => isActive ? 'admin-nav-item active' : 'admin-nav-item'}
            >
              <span className="nav-icon" aria-hidden="true">{icon}</span><span className="nav-label">{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="admin-navbar-user">
          <div className="user-profile">
            <span className="user-avatar" aria-hidden="true">{(username || 'U').slice(0, 1).toUpperCase()}</span>
            <span className="user-details nav-label"><b>{username || 'Người dùng'}</b><small>{roleLabels[role] || 'Tài khoản'}</small></span>
          </div>
          <button className="btn-logout" onClick={signOut} type="button" aria-label="Đăng xuất" title="Đăng xuất">
            <span className="nav-icon" aria-hidden="true">↪</span><span className="nav-label">Đăng xuất</span>
          </button>
        </div>
      </aside>
    </div>
  );
}

export default Menu;
