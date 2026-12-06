import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import axios from 'axios';
import ReceptionComponent from './components/ReceptionComponent';
import Voucher from './components/VoucherComponent';
import MyContext from './contexts/MyContext';

jest.mock('axios', () => ({ get: jest.fn(), post: jest.fn() }));
jest.mock('react-router-dom', () => ({
  NavLink: ({ to, children }) => <a href={to}>{children}</a>
}));

beforeEach(() => {
  jest.useFakeTimers('modern');
  jest.setSystemTime(new Date('2026-12-06T10:00:00+07:00'));
  axios.get.mockReset().mockResolvedValue({ data: [] });
  axios.post.mockReset().mockResolvedValue({ data: {} });
});

afterEach(() => jest.useRealTimers());

const enterText = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

test('the voucher calendar uses the minimum date and displays the chosen date as dd/mm/yyyy', async () => {
  const previousPicker = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'showPicker');
  const showPicker = jest.fn();
  Object.defineProperty(HTMLInputElement.prototype, 'showPicker', { configurable: true, value: showPicker });
  try {
    render(<MyContext.Provider value={{ token: 'token' }}><Voucher /></MyContext.Provider>);
    fireEvent.click(screen.getByRole('button', { name: 'Mở lịch' }));
    expect(showPicker).toHaveBeenCalledTimes(1);
    const [calendar] = showPicker.mock.instances;
    expect(calendar).toHaveAttribute('min', '2026-12-06');
    fireEvent.change(calendar, { target: { value: '2026-12-09' } });
    await waitFor(() => expect(screen.getByLabelText('Ngày hết hạn *')).toHaveValue('09/12/2026'));
  } finally {
    if (previousPicker) Object.defineProperty(HTMLInputElement.prototype, 'showPicker', previousPicker);
    else delete HTMLInputElement.prototype.showPicker;
  }
});

test('voucher dates display as dd/mm/yyyy and new vouchers reject past dates', async () => {
  axios.get.mockResolvedValue({ data: [{
    _id: 'voucher-1', code: 'OLD', discount: 20000,
    expiryDate: '2026-11-02T00:00:00.000Z', computedStatus: 'Expired'
  }] });
  render(<MyContext.Provider value={{ token: 'token' }}><Voucher /></MyContext.Provider>);

  expect(await screen.findByText('02/11/2026')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sửa' }));
  expect(screen.getByLabelText('Ngày hết hạn *')).toHaveValue('02/11/2026');
  fireEvent.click(screen.getByRole('button', { name: 'HỦY' }));

  fireEvent.change(screen.getByPlaceholderText('Ví dụ: NhahangVanLang'), { target: { value: 'NEW' } });
  fireEvent.change(screen.getByPlaceholderText('VD: 20000'), { target: { value: '10000' } });
  const save = screen.getByRole('button', { name: 'Lưu Danh Mục' });
  enterText('Ngày hết hạn *', '05/12/2026');
  fireEvent.click(save);
  expect(screen.getByText('Ngày hết hạn không thể ở quá khứ.')).toBeInTheDocument();
  expect(axios.post).not.toHaveBeenCalled();

  enterText('Ngày hết hạn *', '06/12/2026');
  fireEvent.click(save);
  await screen.findByText('Thêm mã giảm giá mới thành công!');
  expect(axios.post).toHaveBeenCalledWith('/api/admin/vouchers',
    expect.objectContaining({ expiryDate: '2026-12-06' }), expect.anything());
});

test('reception uses dd/mm/yyyy and submits a 24-hour booking in Vietnam time', async () => {
  render(<ReceptionComponent />);
  expect(screen.getByLabelText('Ngày xem')).toHaveValue('06/12/2026');
  enterText('Ngày xem', '08/12/2026');
  expect(axios.get).toHaveBeenCalledWith('/api/admin/tables-status?date=2026-12-08', expect.anything());
  fireEvent.click(screen.getByRole('button', { name: /^Bàn 01,/ }));
  expect(screen.getByLabelText('Ngày đặt bàn')).toHaveValue('08/12/2026');

  enterText('Tên khách hàng', 'Nguyễn Văn A');
  enterText('Số điện thoại', '0912345678');
  enterText('Giờ', '22');
  enterText('Phút', '30');
  const confirm = screen.getByRole('button', { name: 'Xác nhận đặt bàn' });
  enterText('Ngày đặt bàn', '31/02/2027');
  fireEvent.click(confirm);
  expect(screen.getByText('Vui lòng nhập ngày hợp lệ theo dạng dd/mm/yyyy.')).toBeInTheDocument();
  expect(axios.post).not.toHaveBeenCalled();

  enterText('Ngày đặt bàn', '09/12/2026');
  fireEvent.click(confirm);
  await waitFor(() => expect(screen.queryByText('Đặt bàn trước · Bàn 01')).not.toBeInTheDocument());
  expect(axios.post).toHaveBeenCalledWith('/api/admin/reservations',
    expect.objectContaining({ serviceDate: '2026-12-09', reservedAt: '2026-12-09T15:30:00.000Z' }), expect.anything());
  expect(screen.getByLabelText('Ngày xem')).toHaveValue('09/12/2026');
});

test('customer name keeps Vietnamese input intact during composition and normalizes it on submit', async () => {
  render(<ReceptionComponent initialTab="customers" />);
  const name = screen.getByLabelText('Họ và tên');
  const draft = 'Nguye\u0302\u0303n  Va\u0306n A';
  fireEvent.compositionStart(name);
  fireEvent.input(name, { target: { value: draft }, isComposing: true });
  expect(name).toHaveValue(draft);
  fireEvent.compositionEnd(name);

  enterText('Số điện thoại', '0912345678');
  enterText('Tên đăng nhập', 'nguyenvana');
  enterText('Mật khẩu khởi tạo', 'test123');
  fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản khách' }));
  await screen.findByRole('status');
  expect(axios.post).toHaveBeenCalledWith('/api/admin/reception/customers',
    expect.objectContaining({ name: 'Nguyễn Văn A' }), expect.anything());
});
