import React from 'react';
import '../css/AuthLayout.css';

export default function AuthLayout({ children }) {
  return (
    <div className="auth-page">
      <header className="auth-banner">
        <div className="auth-brand">
          <span className="restaurant-symbol" aria-hidden="true" />
          <h1 aria-label="Nhà hàng Văn Lang">NHA HANG VAN LANG</h1>
        </div>
      </header>
      <main className="auth-stage">
        <section className="auth-card">{children}</section>
      </main>
      <footer className="auth-footer">
        <div><span>Nhà hàng Văn Lang</span><span>© {new Date().getFullYear()}</span></div>
      </footer>
    </div>
  );
}
