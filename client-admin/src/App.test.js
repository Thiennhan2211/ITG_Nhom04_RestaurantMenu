import { fireEvent, render, screen } from '@testing-library/react';
import Login from './components/LoginComponent';

jest.mock('axios', () => ({ post: jest.fn() }));
jest.mock('react-router-dom', () => ({
  useNavigate: () => jest.fn(),
  Link: ({ to, children }) => <a href={to}>{children}</a>
}));

test('shows the Văn Lang login and can switch to guest entry', () => {
  render(<Login />);
  expect(screen.getByRole('heading', { name: 'Nhà hàng Văn Lang' })).toBeInTheDocument();
  expect(screen.getByRole('textbox', { name: 'Tên đăng nhập hoặc số điện thoại' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Đăng ký' })).toHaveAttribute('href', '/admin/register');
  fireEvent.click(screen.getByRole('button', { name: 'Khách' }));
  expect(screen.getByRole('textbox', { name: 'Tên của bạn' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Vào thực đơn' })).toBeInTheDocument();
});
