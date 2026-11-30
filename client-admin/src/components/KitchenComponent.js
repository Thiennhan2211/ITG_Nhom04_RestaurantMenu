import React, { Component } from 'react';
import axios from 'axios';
import '../css/KitchenComponent.css';
import ToastNotificationComponent from './ToastNotificationComponent';
import AnimatedList, { listExitDuration, prefersReducedMotion } from './AnimatedList';

const formatDrinkOptions = (options) => {
  if (!options) return '';
  const iceLabels = { normal: 'Đá thường', less: 'Ít đá', none: 'Không đá' };
  return `${iceLabels[options.ice] || iceLabels.normal} · ${Number(options.sugar ?? 100)}% đường`;
};
const formatTableName = (table) => {
  const number = String(table || '').match(/\d+/)?.[0];
  return number ? `Bàn ${String(Number(number)).padStart(2, '0')}` : 'Mang về';
};
const formatAverageTime = (minutes) => {
  if (minutes == null || !Number.isFinite(Number(minutes))) return 'Chưa có';
  const totalMinutes = Math.max(0, Math.round(Number(minutes)));
  if (totalMinutes < 1) return '< 1 Phút';
  const hours = Math.floor(totalMinutes / 60);
  const remainingMinutes = totalMinutes % 60;
  if (!hours) return `${totalMinutes} Phút`;
  return remainingMinutes ? `${hours} Giờ ${remainingMinutes} Phút` : `${hours} Giờ`;
};

const isCooking = ({ status }) => status === 'COOKING' || status === 'APPROVED';
const countItems = (items) => (items || []).reduce((total, item) => total + Number(item.quantity || 1), 0);

const toTicket = (order, now) => {
  const parsedTime = new Date(order.cdate || now).getTime();
  const createdAt = Number.isFinite(parsedTime) ? parsedTime : now;
  const ageMinutes = Math.max(0, Math.floor((now - createdAt) / 60000));
  return {
    id: order._id,
    tableName: formatTableName(order.tableNo || order.table),
    status: isCooking(order) ? 'COOKING' : 'PENDING',
    createdAt,
    ageMinutes,
    isOverdue: ageMinutes >= 15,
    items: order.items?.length ? order.items.map(item => ({
      name: item.product?.name || item.name || 'Món ăn',
      quantity: item.quantity || 1,
      note: [
        item.note,
        ...Object.entries(item.selectedToppings || {}).map(([name, quantity]) => `${name} x${quantity}`),
        formatDrinkOptions(item.drinkOptions)
      ].filter(Boolean).join(' · ')
    })) : [{ name: 'Món ăn từ khách hàng', quantity: 1, note: '' }]
  };
};

const getKitchenBoard = (orders, ticketActions, now) => {
  const activeTickets = orders.filter(order => order.status === 'PENDING' || isCooking(order))
    .map(order => toTicket(order, now));
  const activeIds = new Set(activeTickets.map(ticket => ticket.id));
  const retainedTickets = Object.values(ticketActions).flatMap(({ ticket }) =>
    ticket && !activeIds.has(ticket.id) ? [ticket] : []
  );
  const pendingTickets = [...activeTickets, ...retainedTickets].sort((a, b) => a.createdAt - b.createdAt);

  const completedOrders = orders.filter(order => order.status === 'COMPLETED');
  const recentCompleted = completedOrders
    .map(order => ({ order, finishedAt: new Date(order.completedAt || order.cdate || now) }))
    .filter(({ finishedAt }) => finishedAt.getTime() >= now - 2 * 60 * 60 * 1000)
    .sort((a, b) => b.finishedAt - a.finishedAt);
  const completedItems = recentCompleted.flatMap(({ order, finishedAt }) => {
    const time = finishedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const table = formatTableName(order.tableNo || order.table);
    return (order.items || []).map((item, index) => ({
      id: `${order._id}-${index}`,
      name: `${table} - ${item.product?.name || item.name || 'Món ăn'}`,
      detail: `Số lượng: x${item.quantity || 1} • Xong lúc ${time}`
    }));
  });

  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return {
    pendingTickets,
    completedItems,
    pendingCount: activeTickets.filter(ticket => ticket.status === 'PENDING').length,
    cookingCount: activeTickets.filter(isCooking).reduce((sum, ticket) => sum + countItems(ticket.items), 0),
    todayDoneCount: completedOrders.filter(order => new Date(order.completedAt || order.cdate || 0) >= today)
      .reduce((sum, order) => sum + countItems(order.items), 0)
  };
};

class KitchenComponent extends Component {
  state = {
    orders: [],
    updatedAt: Date.now(),
    averageMinutes: null,
    ticketActions: {},
    toast: null
  };

  completionTimers = new Map();
  ordersFetchId = 0;
  latestOrdersFetchId = 0;

  componentDidMount() {
    this.mounted = true;
    this.fetchRealKitchenData();
    this.timerID = setInterval(this.fetchRealKitchenData, 4000);
  }

  componentWillUnmount() {
    this.mounted = false;
    this.latestOrdersFetchId = this.ordersFetchId;
    clearInterval(this.timerID);
    clearTimeout(this.toastTimer);
    this.completionTimers.forEach(timer => clearTimeout(timer));
    this.completionTimers.clear();
  }

  apiConfig = () => ({ headers: { 'x-access-token': localStorage.getItem('token') } });

  showToast = (message, type = 'success') => {
    clearTimeout(this.toastTimer);
    this.setState({ toast: { message, type } });
    this.toastTimer = setTimeout(() => this.setState({ toast: null }), 3500);
  };

  fetchRealKitchenData = () => {
    const fetchId = ++this.ordersFetchId;
    axios.get('/api/admin/orders/kitchen-average', this.apiConfig())
      .then(({ data }) => {
        if (this.mounted) this.setState({ averageMinutes: data?.averageMinutes ?? null });
      })
      .catch(error => console.error('Lỗi tải thời gian hoàn thành trung bình:', error));

    axios.get('/api/admin/orders', this.apiConfig())
      .then(({ data }) => {
        if (!this.mounted || fetchId <= this.latestOrdersFetchId || !Array.isArray(data)) return;
        this.latestOrdersFetchId = fetchId;
        this.setState({ orders: data, updatedAt: Date.now() });
      })
      .catch(error => console.error('Lỗi tải dữ liệu bếp:', error));
  };

  clearTicketAction = (id) => {
    this.completionTimers.delete(id);
    this.setState(({ ticketActions }) => {
      const actions = { ...ticketActions };
      delete actions[id];
      return { ticketActions: actions };
    });
  };

  updateTicket = async (ticket) => {
    const { id } = ticket;
    if (this.state.ticketActions[id]) return;
    const completing = ticket.status === 'COOKING';
    const status = completing ? 'COMPLETED' : 'COOKING';
    this.setState(({ ticketActions }) => ({
      ticketActions: { ...ticketActions, [id]: { phase: 'saving', ticket } }
    }));

    try {
      const { data } = await axios.put(`/api/admin/orders/status/${id}`, { status }, this.apiConfig());
      if (!this.mounted) return;
      this.latestOrdersFetchId = this.ordersFetchId;
      const updatedAt = Date.now();
      const animateCompletion = completing && !prefersReducedMotion();
      const changes = completing ? { status, completedAt: data?.completedAt || new Date(updatedAt).toISOString() } : { status };
      this.setState(({ orders, ticketActions }) => {
        const actions = { ...ticketActions };
        if (animateCompletion) actions[id] = { phase: 'resolved', ticket };
        else delete actions[id];
        return {
          orders: orders.map(order => order._id === id && order.status !== 'COMPLETED' ? { ...order, ...changes } : order),
          ticketActions: actions,
          updatedAt
        };
      }, () => {
        if (animateCompletion) {
          this.completionTimers.set(id, setTimeout(() => this.clearTicketAction(id), listExitDuration));
        }
      });
      this.showToast(completing ? 'Đơn đã hoàn thành.' : 'Bếp đã nhận đơn và bắt đầu chế biến.');
      this.fetchRealKitchenData();
    } catch (error) {
      if (!this.mounted) return;
      this.clearTicketAction(id);
      this.showToast(error.response?.data?.message || (completing ? 'Không thể hoàn thành đơn.' : 'Không thể nhận đơn.'), 'error');
      if ([404, 409].includes(error.response?.status)) this.fetchRealKitchenData();
    }
  };

  render() {
    const { orders, ticketActions, updatedAt, averageMinutes, toast } = this.state;
    const { pendingTickets, completedItems, pendingCount, cookingCount, todayDoneCount } =
      getKitchenBoard(orders, ticketActions, updatedAt);

    return (
      <div className="kitchen-container">
        <div className="kitchen-title">Màn hình bếp</div>

        {/* 4 Thẻ thống kê tổng quan */}
        <div className="kitchen-stats">
          <div className="k-stat-card">
            <div className="k-stat-label">Đơn chờ bếp nhận</div>
            <div className="k-stat-value highlight">{pendingCount} Phiếu</div>
          </div>
          <div className="k-stat-card">
            <div className="k-stat-label">Món đang chế biến</div>
            <div className="k-stat-value">{cookingCount} Món</div>
          </div>
          <div className="k-stat-card">
            <div className="k-stat-label">Đã xong trong ngày</div>
            <div className="k-stat-value">{todayDoneCount} Món</div>
          </div>
          <div className="k-stat-card">
            <div className="k-stat-label">Thời gian trung bình</div>
            <div className="k-stat-value">{formatAverageTime(averageMinutes)}</div>
          </div>
        </div>

        {/* Khu vực chính chia 2 cột */}
        <div className="kitchen-content">
          {/* Cột trái: Phiếu gọi món đang chờ chế biến từ DB */}
          <div className="cooking-queue-section">
            <div className="section-header">
              <span>Đơn mới &amp; đang chế biến</span>
              <span className="sub-note">Dữ liệu thực tế từ khách hàng quét mã</span>
            </div>

            <AnimatedList className="ticket-grid">
              {pendingTickets.length > 0 ? pendingTickets.map(ticket => {
                const action = ticketActions[ticket.id]?.phase;
                const waiting = ticket.status === 'PENDING';
                return (
                  <article key={ticket.id} className={`ticket-card${ticket.isOverdue && action !== 'resolved' ? ' overdue' : ''}`}
                    aria-label={ticket.tableName} data-action={action}>
                    <div>
                      <div className="ticket-header">
                        <span className="table-title">{ticket.tableName}</span>
                        <span className={`time-badge ${ticket.isOverdue ? 'urgent' : 'normal'}`}>{Math.max(1, ticket.ageMinutes)} phút trước</span>
                      </div>
                      <div className={`kitchen-ticket-status ${action === 'resolved' ? 'done' : waiting ? 'waiting' : 'in-progress'}`}
                        key={action === 'resolved' ? action : ticket.status}>
                        {action === 'resolved' ? 'Đã hoàn thành' : waiting ? 'Chờ bếp nhận' : 'Đang chế biến'}
                      </div>

                      <div className="item-list">
                        {ticket.items.map((item, idx) => (
                          <div key={idx} className="order-item-row">
                            <span><b>x{item.quantity}</b> {item.name}</span>
                            {item.note && <span className="item-note">({item.note})</span>}
                          </div>
                        ))}
                      </div>
                    </div>

                    <button type="button" className="btn-complete" disabled={Boolean(action)} onClick={() => this.updateTicket(ticket)}>
                      {action === 'saving' && <span className="action-spinner" aria-hidden="true" />}
                      {action === 'resolved' && <span aria-hidden="true">✓</span>}
                      {action === 'saving' ? 'Đang cập nhật…' : action === 'resolved' ? 'Hoàn tất' : waiting ? 'Nhận đơn · Bắt đầu chế biến' : 'Hoàn thành món'}
                    </button>
                  </article>
                );
              }) : <div className="no-data" key="empty">Hiện không có phiếu gọi món nào đang chờ trong hệ thống.</div>}
            </AnimatedList>
          </div>

          {/* Cột phải: Món vừa ra bếp từ DB */}
          <div className="completed-history-section">
            <div className="section-header">
              <span>Món Vừa Ra Bếp · 2 Giờ Gần Nhất</span>
            </div>

            <AnimatedList className="history-list">
              {completedItems.length > 0 ? completedItems.map((item) => (
                <div key={item.id} className="history-card">
                  <div className="history-info">
                    <div className="item-name">{item.name}</div>
                    <div className="item-detail">{item.detail}</div>
                  </div>
                  <span className="status-badge-done">Sẵn sàng phục vụ</span>
                </div>
              )) : <div className="no-data" key="empty">Chưa có món nào hoàn thành gần đây.</div>}
            </AnimatedList>
          </div>
        </div>
        <ToastNotificationComponent
          message={toast?.message}
          type={toast?.type}
          onDismiss={() => this.setState({ toast: null })}
        />
      </div>
    );
  }
}

export default KitchenComponent;
