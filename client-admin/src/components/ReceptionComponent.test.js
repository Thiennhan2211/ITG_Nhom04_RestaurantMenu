import { act, fireEvent, render, screen, within } from '@testing-library/react';
import axios from 'axios';
import Reception from './ReceptionComponent';

jest.mock('axios', () => ({ get: jest.fn(), put: jest.fn() }));
jest.mock('react-router-dom', () => ({ NavLink: ({ to, children }) => <a href={to}>{children}</a> }));

test('confirms and removes a request even when a stale poll still contains it', async () => {
  jest.useFakeTimers();
  try {
    const requests = [
      { _id: 'first', tableNo: 'Bàn 01', content: 'Yêu cầu thanh toán', cdate: '2026-11-30T11:25:00.000Z' },
      { _id: 'second', tableNo: 'Bàn 02', content: 'Thêm nước', cdate: '2026-11-30T11:26:00.000Z' }
    ];
    let completePoll;
    const pendingPoll = new Promise(resolve => { completePoll = resolve; });
    let completeRequest;
    axios.put.mockImplementationOnce(() => new Promise(resolve => { completeRequest = resolve; }));
    let firstPoll = true;
    axios.get.mockImplementation(url => {
      if (url !== '/api/admin/service-requests') return Promise.resolve({ data: { success: false } });
      if (!firstPoll) return pendingPoll;
      firstPoll = false;
      return Promise.resolve({ data: requests });
    });

    render(<Reception />);
    const queue = within(screen.getByRole('region', { name: 'Yêu cầu phục vụ' }));
    const firstCard = within((await queue.findByText('Yêu cầu thanh toán')).closest('li'));
    act(() => { jest.advanceTimersByTime(4000); });
    fireEvent.click(firstCard.getByRole('button', { name: 'Đã xử lý' }));
    expect(firstCard.getByRole('button', { name: 'Đang cập nhật…' })).toBeDisabled();
    expect(axios.put).toHaveBeenCalledWith('/api/admin/service-requests/first/status', { status: 'RESOLVED' }, expect.any(Object));

    await act(async () => { completeRequest({ data: { ...requests[0], status: 'RESOLVED' } }); });
    expect(firstCard.getByText('Hoàn tất')).toBeInTheDocument();
    expect(queue.getByRole('status')).toHaveTextContent('1 đang chờ');
    act(() => { jest.advanceTimersByTime(500); });
    await act(async () => { completePoll({ data: requests }); });
    expect(queue.queryByText('Yêu cầu thanh toán')).not.toBeInTheDocument();

    axios.put.mockRejectedValueOnce(new Error('Temporary error'));
    fireEvent.click(queue.getByRole('button', { name: 'Đã xử lý' }));
    expect(await queue.findByRole('alert')).toHaveTextContent('Không thể cập nhật yêu cầu phục vụ.');
    expect(queue.getByRole('button', { name: 'Đã xử lý' })).toBeEnabled();
  } finally {
    jest.useRealTimers();
  }
});
