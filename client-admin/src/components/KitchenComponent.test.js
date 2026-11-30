import { act, fireEvent, render, screen, within } from '@testing-library/react';
import axios from 'axios';
import Kitchen from './KitchenComponent';

jest.mock('axios', () => ({ get: jest.fn(), put: jest.fn() }));

test('confirms kitchen transitions, keeps the dish name, and ignores an older poll', async () => {
  jest.useFakeTimers();
  try {
    const order = {
      _id: 'order-1', status: 'PENDING', tableNo: 'Bàn 01', cdate: new Date().toISOString(),
      items: [{ product: { name: 'Miến gà' }, quantity: 2 }]
    };
    let orders = [order];
    let stalePoll;
    let delayNextPoll = false;
    axios.get.mockImplementation(url => {
      if (url.endsWith('kitchen-average')) return Promise.resolve({ data: { averageMinutes: 10 } });
      if (delayNextPoll) {
        delayNextPoll = false;
        return new Promise(resolve => { stalePoll = resolve; });
      }
      return Promise.resolve({ data: orders });
    });
    let confirmUpdate;
    axios.put.mockImplementation(() => new Promise(resolve => { confirmUpdate = resolve; }));

    render(<Kitchen />);
    const card = within(await screen.findByRole('article', { name: 'Bàn 01' }));
    fireEvent.click(card.getByRole('button', { name: /Nhận đơn/ }));
    expect(card.getByRole('button', { name: 'Đang cập nhật…' })).toBeDisabled();
    expect(axios.put).toHaveBeenLastCalledWith('/api/admin/orders/status/order-1', { status: 'COOKING' }, expect.any(Object));
    await act(async () => {
      orders = [{ ...order, status: 'COOKING' }];
      confirmUpdate({ data: { _id: order._id, status: 'COOKING' } });
    });
    expect(card.getByText('Đang chế biến')).toBeInTheDocument();

    delayNextPoll = true;
    act(() => { jest.advanceTimersByTime(4000); });
    fireEvent.click(card.getByRole('button', { name: 'Hoàn thành món' }));
    expect(axios.put).toHaveBeenLastCalledWith('/api/admin/orders/status/order-1', { status: 'COMPLETED' }, expect.any(Object));
    await act(async () => {
      const completedAt = new Date().toISOString();
      orders = [{ ...order, status: 'COMPLETED', completedAt }];
      confirmUpdate({ data: { _id: order._id, status: 'COMPLETED', completedAt, items: [{ product: 'unpopulated-product-id' }] } });
    });
    expect(card.getByRole('button', { name: 'Hoàn tất' })).toBeDisabled();
    expect(screen.getByText('Bàn 01 - Miến gà')).toBeInTheDocument();
    act(() => { jest.advanceTimersByTime(500); });
    await act(async () => { stalePoll({ data: [{ ...order, status: 'COOKING' }] }); });
    expect(screen.queryByRole('article', { name: 'Bàn 01' })).not.toBeInTheDocument();
    expect(screen.getByText('Bàn 01 - Miến gà')).toBeInTheDocument();
  } finally {
    jest.useRealTimers();
  }
});
