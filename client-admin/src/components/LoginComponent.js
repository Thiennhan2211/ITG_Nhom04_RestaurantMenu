import React, { useContext, useState } from 'react';
import axios from 'axios';
import { useNavigate, Link } from 'react-router-dom';
import MyContext from '../contexts/MyContext';
import { getCustomerAppUrl, getTableContext } from '../utils/customerAppUrl';
import AuthLayout from './AuthLayout';

const roleHome = {
  admin: '/admin/report',
  receptionist: '/admin/reception',
  kitchen: '/admin/kitchen'
};

function Login() {
  const context = useContext(MyContext);
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [guestName, setGuestName] = useState('');
  const [loginMode, setLoginMode] = useState('account');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');

    if (!username.trim() || !password) {
      setError('Vui lòng nhập tên đăng nhập và mật khẩu.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await axios.post('/api/admin/login', {
        username: username.trim(),
        password
      });
      const { token, role, username: accountName } = response.data || {};

      if (!token || (role !== 'customer' && !roleHome[role])) {
        setError(response.data?.message || 'Máy chủ trả về thông tin đăng nhập không hợp lệ.');
        return;
      }

      const signedInUsername = accountName || username.trim();
      context.signIn({ token, role, username: signedInUsername });

      if (role === 'customer') {
        const tableNumber = getTableContext();
        window.location.assign(getCustomerAppUrl({ token, username: signedInUsername, tableNumber }));
        return;
      }

      navigate(roleHome[role], { replace: true });
    } catch (requestError) {
      setError(
        requestError.response?.data?.message ||
        'Không thể kết nối đến máy chủ. Vui lòng kiểm tra máy chủ rồi thử lại.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleGuestContinue = async (event) => {
    event.preventDefault();
    setError('');
    const name = guestName.trim();
    if (!name) {
      setError('Vui lòng nhập tên của bạn.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await axios.post('/api/admin/guest-session', { name });
      const { token, username } = response.data || {};
      if (!token) throw new Error(response.data?.message || 'Không thể tạo phiên khách.');
      const customerName = username || name;
      context.signIn({ token, role: 'customer', username: customerName });
      const tableNumber = getTableContext();
      window.location.assign(getCustomerAppUrl({ token, username: customerName, tableNumber }));
    } catch (requestError) {
      setError(requestError.response?.data?.message || requestError.message || 'Không thể tiếp tục với tư cách khách.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const tableNumber = getTableContext();
  const tableQuery = tableNumber ? `?table=${tableNumber}` : '';

  return (
    <AuthLayout>
        <div className="login-mode-switch" role="group" aria-label="Chọn cách vào thực đơn">
          <button type="button" aria-pressed={loginMode === 'account'} onClick={() => { setLoginMode('account'); setError(''); }}>
            Đăng nhập
          </button>
          <button type="button" aria-pressed={loginMode === 'guest'} onClick={() => { setLoginMode('guest'); setError(''); }}>
            Khách
          </button>
        </div>
        <h2>{loginMode === 'guest' ? 'Tiếp tục với tư cách khách' : 'Đăng nhập'}</h2>
        {loginMode === 'account' ? <form onSubmit={handleSubmit}>
          <div className="input-group">
            <input
              type="text"
              autoComplete="username"
              aria-label="Tên đăng nhập hoặc số điện thoại"
              placeholder="Tên đăng nhập hoặc số điện thoại"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </div>
          <div className="input-group">
            <input
              type="password"
              autoComplete="current-password"
              aria-label="Mật khẩu"
              placeholder="Mật khẩu"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </div>

          {error && <p role="alert" className="auth-message error">{error}</p>}

          <button type="submit" disabled={isSubmitting} className="auth-submit">
            {isSubmitting ? 'Đang đăng nhập…' : 'Đăng nhập'}
          </button>
        </form> : <form onSubmit={handleGuestContinue}>
          <div className="input-group">
            <input
              type="text"
              autoComplete="name"
              aria-label="Tên của bạn"
              placeholder="Tên của bạn"
              value={guestName}
              maxLength="100"
              onChange={(event) => setGuestName(event.target.value)}
            />
          </div>
          {error && <p role="alert" className="auth-message error">{error}</p>}
          <button type="submit" disabled={isSubmitting} className="auth-submit">
            {isSubmitting ? 'Đang kết nối…' : 'Vào thực đơn'}
          </button>
        </form>}

        {loginMode === 'account' && <div className="switch-auth">
          <Link to={`/admin/forgot-password${tableQuery}`}>Quên mật khẩu?</Link>
          <div>Bạn chưa có tài khoản? <Link to={`/admin/register${tableQuery}`}>Đăng ký</Link></div>
        </div>}
    </AuthLayout>
  );
}

export default Login;
