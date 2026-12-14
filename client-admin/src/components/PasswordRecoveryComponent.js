import React, { useState } from 'react';
import axios from 'axios';
import { Link, useLocation } from 'react-router-dom';
import { getTableContext } from '../utils/customerAppUrl';
import AuthLayout from './AuthLayout';

export default function PasswordRecovery({ reset = false }) {
  const { hash } = useLocation();
  const token = new URLSearchParams(hash.slice(1)).get('token') || '';
  const table = getTableContext();
  const tableQuery = table ? `?table=${table}` : '';
  const [login, setLogin] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const invalidLink = reset && !/^[a-f0-9]{64}$/.test(token);

  async function submit(event) {
    event.preventDefault();
    if (pending || invalidLink || message) return;
    setError('');
    if (reset && password !== confirmPassword) {
      setError('Mật khẩu nhập lại không khớp.');
      return;
    }

    setPending(true);
    try {
      const { data } = await axios.post(`/api/admin/customer-password/${reset ? 'reset' : 'forgot'}`,
        reset ? { token, password } : { login: login.trim(), email: email.trim() });
      setPassword('');
      setConfirmPassword('');
      setMessage(data.message);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không thể kết nối đến máy chủ. Vui lòng thử lại.');
    } finally {
      setPending(false);
    }
  }

  return (
    <AuthLayout>
      <h2>{reset ? 'Đặt lại mật khẩu' : 'Quên mật khẩu'}</h2>
      {invalidLink && <p role="alert" className="auth-message error">Liên kết không hợp lệ. Vui lòng yêu cầu liên kết mới.</p>}
      {message && <p role="status" className="auth-message success">{message}</p>}
      {!invalidLink && !message && (
        <form onSubmit={submit}>
          {reset ? (
            <>
              <div className="input-group">
                <input type="password" autoComplete="new-password" aria-label="Mật khẩu mới" placeholder="Mật khẩu mới (ít nhất 6 ký tự)"
                  required minLength={6} maxLength={128} value={password} onChange={event => setPassword(event.target.value)} />
              </div>
              <div className="input-group">
                <input type="password" autoComplete="new-password" aria-label="Nhập lại mật khẩu mới" placeholder="Nhập lại mật khẩu mới"
                  required maxLength={128} value={confirmPassword} onChange={event => setConfirmPassword(event.target.value)} />
              </div>
            </>
          ) : (
            <>
              <div className="input-group">
                <input type="text" autoComplete="username" aria-label="Tên đăng nhập hoặc số điện thoại" placeholder="Tên đăng nhập hoặc số điện thoại"
                  required maxLength={254} value={login} onChange={event => setLogin(event.target.value)} />
              </div>
              <div className="input-group">
                <input type="email" autoComplete="email" aria-label="Email đã đăng ký" placeholder="Email đã đăng ký"
                  required maxLength={254} value={email} onChange={event => setEmail(event.target.value)} />
              </div>
            </>
          )}
          {error && <p role="alert" className="auth-message error">{error}</p>}
          <button type="submit" disabled={pending} className="auth-submit">
            {pending ? 'Đang xử lý…' : reset ? 'Lưu mật khẩu mới' : 'Gửi liên kết đặt lại'}
          </button>
        </form>
      )}
      <div className="switch-auth"><Link to={`/admin/login${tableQuery}`}>Quay lại đăng nhập</Link></div>
      {reset && !message && (
        <div className="switch-auth"><Link to={`/admin/forgot-password${tableQuery}`}>Yêu cầu liên kết mới</Link></div>
      )}
    </AuthLayout>
  );
}
