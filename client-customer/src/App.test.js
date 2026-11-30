import { fireEvent, render, screen, within } from '@testing-library/react';
import axios from 'axios';
import App from './App';

jest.mock('axios', () => ({
  get: jest.fn(),
  post: jest.fn(),
  patch: jest.fn(),
  put: jest.fn(),
  interceptors: { request: { use: jest.fn() }, response: { use: jest.fn() } }
}));

function addProductToCart() {
  const detail = screen.getByRole('dialog', { name: 'Bún bò' });
  const overlay = detail.parentElement;
  fireEvent.click(within(detail).getByRole('button', { name: /thêm món/i }));
  expect(overlay).toHaveClass('is-closing');
  const animationEnd = new Event('animationend', { bubbles: true });
  Object.defineProperty(animationEnd, 'animationName', { value: 'dialog-fade-out' });
  fireEvent(overlay, animationEnd);
  expect(overlay).not.toBeInTheDocument();
}

test('edits the correct cart line and updates a pending order', async () => {
  localStorage.setItem('token', 'customer-test');
  localStorage.setItem('role', 'customer');
  const product = {
    _id: 'dish-1', name: 'Bún bò', price: 59000, status: 'Active',
    toppings: [{ name: 'Chả', price: 12000 }]
  };
  const order = {
    _id: 'order-1', status: 'PENDING', paymentStatus: 'UNPAID', itemsRevision: 0,
    items: [{ product, quantity: 1, selectedToppings: { Chả: 2 } }], total: 83000
  };
  let orders = [];
  axios.get.mockImplementation(url => Promise.resolve({ data: {
    '/api/admin/categories': [],
    '/api/admin/products': [product],
    '/api/admin/customer/orders': orders,
    '/api/admin/customer-vouchers': { canUseVouchers: false }
  }[url] }));
  axios.post.mockImplementation(() => {
    orders = [order];
    return Promise.resolve({ data: order });
  });
  axios.patch.mockImplementation(() => {
    orders = [{ ...order, itemsRevision: 1, items: [
      { product, quantity: 1, selectedToppings: { Chả: 1 } }
    ], total: 71000 }];
    return Promise.resolve({ data: orders[0] });
  });
  axios.put.mockImplementation(() => {
    orders = [{ ...orders[0], status: 'CANCELED' }];
    return Promise.resolve({ data: { order: orders[0] } });
  });

  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Chọn Bún bò' }));
  addProductToCart();
  fireEvent.click(screen.getByRole('button', { name: 'Chọn Bún bò' }));
  addProductToCart();
  fireEvent.click(screen.getByRole('button', { name: 'Món đã gọi (2)' }));
  const cart = within(screen.getByRole('dialog', { name: 'Món đã gọi' }));
  fireEvent.click(cart.getAllByRole('button', { name: 'Chỉnh sửa' })[1]);
  const increase = cart.getByRole('button', { name: 'Tăng Chả' });
  fireEvent.click(increase);
  fireEvent.click(increase);
  fireEvent.click(cart.getByRole('button', { name: 'Lưu thay đổi' }));
  fireEvent.click(cart.getAllByRole('button', { name: 'Xoá Bún bò' })[0]);
  expect(cart.getByText('Chả × 2')).toBeInTheDocument();
  fireEvent.click(cart.getByRole('button', { name: 'Gửi bếp · 83.000đ' }));
  expect(axios.post.mock.calls[0][1].items).toEqual([
    expect.objectContaining({ product: product._id, selectedToppings: { Chả: 2 } })
  ]);
  fireEvent.click(await cart.findByRole('button', { name: 'Sửa topping' }));
  expect(cart.queryByRole('button', { name: /xoá.*khỏi đơn/i })).not.toBeInTheDocument();
  fireEvent.click(cart.getByRole('button', { name: 'Giảm Chả' }));
  fireEvent.click(cart.getByRole('button', { name: 'Lưu thay đổi' }));
  expect(axios.patch).toHaveBeenCalledWith('/api/admin/customer/orders/order-1/items/0', {
    revision: 0, selectedToppings: { Chả: 1 }
  });
  expect(await cart.findByText('Chả × 1')).toBeInTheDocument();
  fireEvent.click(cart.getByRole('button', { name: 'Huỷ đơn' }));
  expect(axios.put).toHaveBeenCalledWith('/api/admin/customer/orders/order-1/cancel', {}, expect.any(Object));
  expect(await cart.findByText('Bạn chưa có đơn nào đang xử lý.')).toBeInTheDocument();
  localStorage.clear();
});
