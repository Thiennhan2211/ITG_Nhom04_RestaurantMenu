import { fireEvent, render, screen, within } from '@testing-library/react';
import axios from 'axios';
import { useLocation } from 'react-router-dom';
import Customer from './components/CustomerComponent';
import Login from './components/LoginComponent';
import PasswordRecovery from './components/PasswordRecoveryComponent';
import MyContext from './contexts/MyContext';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn(), put: jest.fn() }));
jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
  useLocation: jest.fn(),
  Link: ({ to, children }) => <a href={to}>{children}</a>
}));

beforeEach(() => {
  jest.resetAllMocks();
  useLocation.mockReturnValue({ hash: '' });
  sessionStorage.clear();
});

const type = (name, value) => fireEvent.change(screen.getByLabelText(name), { target: { value } });

test('the login page opens customer recovery and preserves the table on return', async () => {
  sessionStorage.setItem('qrmenuTableNumber', '05');
  axios.post.mockResolvedValue({ data: { message: 'Kiểm tra email đã đăng ký.' } });
  const page = render(<Login />);
  expect(screen.getByRole('link', { name: 'Quên mật khẩu?' })).toHaveAttribute('href', '/admin/forgot-password?table=05');
  page.unmount();
  render(<PasswordRecovery />);
  type('Tên đăng nhập hoặc số điện thoại', 'khach05');
  type('Email đã đăng ký', 'khach@example.test');
  fireEvent.click(screen.getByRole('button', { name: 'Gửi liên kết đặt lại' }));

  expect(await screen.findByRole('status')).toHaveTextContent('Kiểm tra email đã đăng ký.');
  expect(axios.post).toHaveBeenCalledWith('/api/admin/customer-password/forgot', {
    login: 'khach05', email: 'khach@example.test'
  });
  expect(screen.getByRole('link', { name: 'Quay lại đăng nhập' })).toHaveAttribute('href', '/admin/login?table=05');
});

test('a customer reset submits the email token and a confirmed new password', async () => {
  const token = 'd'.repeat(64);
  useLocation.mockReturnValue({ hash: `#token=${token}` });
  axios.post.mockResolvedValue({ data: { message: 'Đã cập nhật mật khẩu.' } });
  render(<PasswordRecovery reset />);

  type('Mật khẩu mới', 'new-password');
  type('Nhập lại mật khẩu mới', 'different');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  expect(screen.getByRole('alert')).toHaveTextContent('Mật khẩu nhập lại không khớp.');
  expect(axios.post).not.toHaveBeenCalled();

  type('Nhập lại mật khẩu mới', 'new-password');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  expect(await screen.findByRole('status')).toHaveTextContent('Đã cập nhật mật khẩu.');
  expect(axios.post).toHaveBeenCalledWith('/api/admin/customer-password/reset', { token, password: 'new-password' });
  expect(screen.queryByLabelText('Mật khẩu mới')).not.toBeInTheDocument();
});

test('an admin can see the username and set a new password for a customer account', async () => {
  axios.get.mockResolvedValue({ data: {
    accounts: [{ _id: 'customer-1', name: 'Khách minh họa', username: 'khach05', role: 'customer', accountType: 'customer', accountKind: 'customer' }],
    total: 1
  } });
  axios.put.mockResolvedValue({ data: { success: true } });
  render(<MyContext.Provider value={{ token: 'admin-session', username: 'admin' }}><Customer /></MyContext.Provider>);

  fireEvent.click(await screen.findByRole('button', { name: 'Chi tiết' }));
  const dialog = within(screen.getByRole('dialog', { name: 'Khách minh họa' }));
  expect(dialog.getByText('khach05')).toBeInTheDocument();
  fireEvent.click(dialog.getByRole('button', { name: 'Đặt lại mật khẩu' }));
  expect(dialog.getByLabelText('Mật khẩu mới')).toHaveValue('');
  type('Mật khẩu mới', 'new-password');
  type('Nhập lại mật khẩu mới', 'new-password');
  fireEvent.click(dialog.getByRole('button', { name: 'Lưu mật khẩu mới' }));

  expect(await screen.findByRole('status')).toHaveTextContent('Đã đặt mật khẩu mới.');
  expect(axios.put).toHaveBeenCalledWith('/api/admin/accounts/customer/customer-1/password',
    { password: 'new-password' }, { headers: { 'x-access-token': 'admin-session' } });
});
