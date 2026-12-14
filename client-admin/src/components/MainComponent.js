import React, { Component, useEffect } from 'react';
import MyContext from '../contexts/MyContext';
import Menu from './MenuComponent';
import Login from './LoginComponent';
import PasswordRecovery from './PasswordRecoveryComponent';
import Reception from './ReceptionComponent';
import Kitchen from './KitchenComponent';
import KitchenMenu from './KitchenMenuComponent';
import { Navigate, Route, Routes } from 'react-router-dom';
import { getCustomerAppUrl } from '../utils/customerAppUrl';
import Report from './ReportComponent';
import Category from './CategoryComponent';
import Product from './ProductComponent';
import Order from './OrderComponent';
import Customer from './CustomerComponent';
import Voucher from './VoucherComponent';
import Register from './RegisterComponent'; // Đã có import đầy đủ
import '../ModernTheme.css';

function CustomerAppRedirect() {
  useEffect(() => {
    const tableNumber = new URLSearchParams(window.location.search).get('table') || '';
    window.location.replace(getCustomerAppUrl({ tableNumber }));
  }, []);

  return null;
}

class Main extends Component {
  static contextType = MyContext;

  render() {
    const { token, role } = this.context;
    const recognizedRoles = ['admin', 'receptionist', 'kitchen', 'customer'];

    return (
      <div className="application-root">
        <Routes>
          {/* Đưa route /register ra ngoài để ai cũng có thể vào xem form đăng ký */}
          <Route path="/register" element={<Register />} />
          <Route path="/admin/register" element={<Register />} />
          <Route path="/admin/forgot-password" element={<PasswordRecovery key="forgot" />} />
          <Route path="/admin/reset-password" element={<PasswordRecovery key="reset" reset />} />

          {/* Nếu chưa đăng nhập hoặc sai role thì hiển thị trang Login */}
          {!token || !recognizedRoles.includes(role) ? (
            <Route path="*" element={<Login />} />
          ) : (
            /* Khi đã đăng nhập thành công thì hiển thị Menu và các trang quản trị tương ứng */
            <>
              <Route path="/*" element={
                  <div className="app-shell">
                    <Menu />
                    <main className="app-main">
                      <div className="workspace-content">
                    <Routes>
                      {role === 'admin' && (
                        <>
                          <Route path="/admin" element={<Navigate to="/admin/report" replace />} />
                          <Route path="/admin/report" element={<Report />} />
                          <Route path="/admin/category" element={<Category />} />
                          <Route path="/admin/product" element={<Product />} />
                          <Route path="/admin/order" element={<Order />} />
                          <Route path="/admin/customer" element={<Customer />} />
                          <Route path="/admin/voucher" element={<Voucher />} />
                          <Route path="*" element={<Navigate to="/admin/report" replace />} />
                        </>
                      )}

                      {role === 'receptionist' && (
                        <>
                          <Route path="/admin/reception" element={<Reception initialTab="service" />} />
                          <Route path="/admin/reception/customers" element={<Reception initialTab="customers" />} />
                          <Route path="*" element={<Navigate to="/admin/reception" replace />} />
                        </>
                      )}

                      {role === 'kitchen' && (
                        <>
                          <Route path="/admin/kitchen" element={<Kitchen />} />
                          <Route path="/admin/kitchen/menu" element={<KitchenMenu />} />
                          <Route path="*" element={<Navigate to="/admin/kitchen" replace />} />
                        </>
                      )}

                      {role === 'customer' && (
                        <Route path="*" element={<CustomerAppRedirect />} />
                      )}
                    </Routes>
                      </div>
                    </main>
                    <div className="workspace-footer" aria-hidden="true" />
                  </div>
              } />
            </>
          )}
        </Routes>
      </div>
    );
  }
}

export default Main;
