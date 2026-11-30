import React, { useState } from 'react';
import AnimatedDialog from './AnimatedDialog';
import '../css/CartModalComponent.css';

const money = (value) => `${Number(value || 0).toLocaleString('vi-VN')}đ`;

const orderStatus = (status) => {
  const labels = {
    PENDING: 'Chờ xác nhận',
    COOKING: 'Đang chế biến',
    APPROVED: 'Đang chế biến',
    COMPLETED: 'Hoàn thành',
    CANCELED: 'Đã hủy',
    CANCELLED: 'Đã hủy'
  };
  return labels[status] || 'Đang xử lý';
};

const drinkOptionsText = (options) => {
  if (!options || typeof options !== 'object') return '';
  const iceLabels = { normal: 'Đá thường', less: 'Ít đá', none: 'Không đá' };
  return `${iceLabels[options.ice] || iceLabels.normal} · ${Number(options.sugar ?? 100)}% đường`;
};

const toppingEntries = (item) => Object.entries(item.selectedToppings || {})
  .filter(([, quantity]) => Number(quantity) > 0);

const calculateLineTotal = (item) => {
  const toppings = (item.toppings || []).reduce(
    (sum, topping) => sum + Number(topping.price || 0) * Number(item.selectedToppings?.[topping.name] || 0), 0
  );
  return (Number(item.price || 0) + toppings) * item.quantity;
};

function QuantityStepper({ label, value, minimum, onChange }) {
  return (
    <div className="qty-stepper">
      <button type="button" disabled={value <= minimum} aria-label={`Giảm ${label}`} onClick={() => onChange(value - 1)}>−</button>
      <span>{value}</span>
      <button type="button" aria-label={`Tăng ${label}`} onClick={() => onChange(value + 1)}>+</button>
    </div>
  );
}

function ItemEditor({ item, sent, busy, onSave, onClose }) {
  const [quantity, setQuantity] = useState(item.quantity || 1);
  const [note, setNote] = useState(item.note || '');
  const [toppings, setToppings] = useState(() => Object.fromEntries(toppingEntries(item)));
  const prices = new Map((item.product?.toppings || item.toppings || []).map(topping => [topping.name, topping.price]));
  const names = sent ? toppingEntries(item).map(([name]) => name) : [...prices.keys()];

  const save = (event) => {
    event.preventDefault();
    const selectedToppings = Object.fromEntries(Object.entries(toppings).filter(([, count]) => count > 0));
    onSave({ quantity, note: note.trim(), selectedToppings });
  };

  return (
    <form className="cart-item-editor" onSubmit={save}>
      <fieldset disabled={busy}>
        {!sent && (
          <div className="editor-row">
            <span className="editor-label">Số phần</span>
            <QuantityStepper label="số phần" value={quantity} minimum={1} onChange={setQuantity} />
          </div>
        )}
        {!item.drinkOptions && names.length > 0 && (
          <div className="editor-block">
            <span className="editor-label">Topping mỗi phần</span>
            {names.map(name => (
              <div className="editor-topping-row" key={name}>
                <div className="editor-topping-info">
                  <b>{name}</b>
                  {prices.has(name) && <small>+{money(prices.get(name))}</small>}
                </div>
                <QuantityStepper
                  label={name}
                  value={Number(Object.hasOwn(toppings, name) ? toppings[name] : 0)}
                  minimum={0}
                  onChange={count => setToppings(current => ({ ...current, [name]: count }))}
                />
              </div>
            ))}
          </div>
        )}
        {!sent && (
          <label className="editor-block">
            <span className="editor-label">Ghi chú cho bếp</span>
            <input className="editor-note-input" value={note} onChange={event => setNote(event.target.value)} />
          </label>
        )}
        <div className="editor-save-group">
          <button type="button" className="editor-cancel-btn" onClick={onClose}>Huỷ</button>
          <button type="submit" className="editor-save-btn">{busy ? 'Đang lưu…' : 'Lưu thay đổi'}</button>
        </div>
      </fieldset>
    </form>
  );
}

function ItemDetails({ item }) {
  const toppings = toppingEntries(item);
  return (
    <>
      {toppings.length > 0 && <p className="cart-item-extras">{toppings.map(([name, count]) => `${name} × ${count}`).join(', ')}</p>}
      {item.drinkOptions && <p className="cart-item-extras">{drinkOptionsText(item.drinkOptions)}</p>}
      {item.note && <p className="cart-item-note">Ghi chú: {item.note}</p>}
    </>
  );
}

function CartModalComponent(props) {
  const {
    cart = [],
    unavailableCart = [],
    orders = [],
    activeTab = 'current',
    historyLoading = false,
    historyError = '',
    availableVouchers = [],
    canUseVouchers = false,
    voucherAccessChecked = false,
    voucherCode = '',
    appliedVoucher,
    voucherError = '',
    isApplyingVoucher = false,
    isSubmittingOrder = false,
    cancellingOrderId = '',
    updatingOrderId = '',
    onHistoryTabChange,
    onVoucherCodeChange,
    onApplyVoucher,
    onSelectVoucher,
    onClearVoucher,
    onClose,
    onSubmitOrder,
    onCancelOrder,
    onUpdateOrderToppings,
    onUpdateCartItem,
    onRemoveCartItem
  } = props;

  const [editingCartId, setEditingCartId] = useState(null);
  const [editingOrderLine, setEditingOrderLine] = useState('');
  const orderBusy = Boolean(updatingOrderId || cancellingOrderId);
  const subtotal = cart.reduce((sum, item) => sum + Number(item.totalPrice ?? calculateLineTotal(item)), 0);
  const discount = Math.min(subtotal, Number(appliedVoucher?.discountAmount || 0));
  const total = Math.max(0, subtotal - discount);
  const itemCount = cart.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const currentOrders = orders.filter((order) => !['COMPLETED', 'CANCELED', 'CANCELLED'].includes(order.status));
  const previousOrders = orders.filter((order) => ['COMPLETED', 'CANCELED', 'CANCELLED'].includes(order.status));
  const shownOrders = activeTab === 'current' ? currentOrders : previousOrders;

  return (
    <AnimatedDialog variant="cart" titleId="cart-modal-title" onClose={onClose}>
      {closeDialog => <>
        <header className="cart-modal-header">
          <div>
            <div className="cart-modal-brand">NHÀ HÀNG VĂN LANG</div>
            <h2 id="cart-modal-title">Món đã gọi</h2>
          </div>
          <button type="button" className="cart-modal-close" aria-label="Đóng" onClick={closeDialog}>×</button>
        </header>

        <div className="cart-modal-body">
          <section className="cart-section">
            <div className="cart-section-heading">
              <div>
                <h3>Giỏ món hiện tại</h3>
                <p>{itemCount} món chờ gửi bếp</p>
              </div>
            </div>
            {unavailableCart.length > 0 && (
              <div className="cart-unavailable-note" role="status">
                Món tạm hết sẽ hiện lại trong giỏ khi bếp bật bán.
                <ul className="cart-unavailable-list">
                  {unavailableCart.map(item => (
                    <li key={item.cartItemId}>
                      <span>{item.quantity} × {item.name}</span>
                      <button type="button" className="cart-delete-btn" disabled={isSubmittingOrder} onClick={() => onRemoveCartItem(item.cartItemId)}>Xoá</button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {cart.length ? (
              <div className="cart-items-list">
                {cart.map(item => {
                  const editing = editingCartId === item.cartItemId;
                  return (
                    <article className={`cart-item-card ${editing ? 'is-editing' : ''}`} key={item.cartItemId}>
                      <div className="cart-item-topline">
                        <div>
                          <h4>{item.name}</h4>
                          <p>{item.quantity} phần</p>
                        </div>
                        <strong>{money(item.totalPrice ?? calculateLineTotal(item))}</strong>
                      </div>
                      <ItemDetails item={item} />
                      <div className="cart-item-actions">
                        <button type="button" className="cart-edit-btn" disabled={isSubmittingOrder} aria-expanded={editing}
                          onClick={() => setEditingCartId(editing ? null : item.cartItemId)}>Chỉnh sửa</button>
                        <button type="button" className="cart-delete-btn" disabled={isSubmittingOrder} aria-label={`Xoá ${item.name}`}
                          onClick={() => {
                            onRemoveCartItem(item.cartItemId);
                            if (editing) setEditingCartId(null);
                          }}>Xoá</button>
                      </div>
                      {editing && (
                        <ItemEditor
                          item={item}
                          busy={isSubmittingOrder}
                          onClose={() => setEditingCartId(null)}
                          onSave={changes => {
                            const updated = { ...item, ...changes };
                            onUpdateCartItem({ ...updated, totalPrice: calculateLineTotal(updated) });
                            setEditingCartId(null);
                          }}
                        />
                      )}
                    </article>
                  );
                })}
              </div>
            ) : !unavailableCart.length && (
              <div className="cart-empty">Chọn món trong thực đơn để bắt đầu gọi món.</div>
            )}
          </section>

          {canUseVouchers && (
          <section className="voucher-panel">
            <div className="cart-section-heading">
              <div>
                <h3>Mã ưu đãi</h3>
                <p>Chọn mã còn hiệu lực hoặc nhập mã của bạn</p>
              </div>
              {appliedVoucher && <button type="button" className="voucher-remove" onClick={onClearVoucher}>Bỏ mã</button>}
            </div>
            <form className="voucher-entry" onSubmit={(event) => { event.preventDefault(); onApplyVoucher?.(); }}>
              <input
                type="text"
                value={voucherCode}
                onChange={(event) => onVoucherCodeChange?.(event.target.value)}
                placeholder="NHẬP MÃ GIẢM GIÁ"
                aria-label="Mã giảm giá"
                disabled={isApplyingVoucher || Boolean(appliedVoucher)}
              />
              <button type="submit" disabled={isApplyingVoucher || !voucherCode.trim() || Boolean(appliedVoucher)}>
                {isApplyingVoucher ? 'Đang kiểm tra…' : appliedVoucher ? 'Đã áp dụng' : 'Áp dụng'}
              </button>
            </form>
            {voucherError && <p className="voucher-error" role="alert">{voucherError}</p>}
            {appliedVoucher && (
              <div className="voucher-applied">
                <span><b>{appliedVoucher.code}</b>{appliedVoucher.title ? ` · ${appliedVoucher.title}` : ''}</span>
                <strong>−{money(discount)}</strong>
              </div>
            )}
            {availableVouchers.length > 0 && (
              <div className="available-vouchers">
                {availableVouchers.map((voucher) => (
                  <button
                    type="button"
                    className={`available-voucher ${appliedVoucher?.code === voucher.code ? 'selected' : ''}`}
                    key={voucher._id || voucher.code}
                    onClick={() => onSelectVoucher?.(voucher.code)}
                    disabled={isApplyingVoucher || Boolean(appliedVoucher)}
                  >
                    <span>
                      <b>{voucher.title || voucher.code}</b>
                      <small>{voucher.description || (voucher.discountType === 'percent' ? `Giảm ${voucher.discount}%` : `Giảm ${money(voucher.discount)}`)}{Number(voucher.minOrder) > 0 ? ` · Đơn từ ${money(voucher.minOrder)}` : ''}</small>
                    </span>
                    <strong>{appliedVoucher?.code === voucher.code ? '✓' : '+'}</strong>
                  </button>
                ))}
              </div>
            )}
          </section>
          )}
          {voucherAccessChecked && !canUseVouchers && (
            <section className="voucher-panel voucher-locked-panel" aria-label="Mã ưu đãi">
              <h3>Mã ưu đãi</h3>
              <p>Chỉ tài khoản đã đăng nhập mới có thể sử dụng voucher.</p>
            </section>
          )}

          <section className="cart-section order-history-section">
            <div className="cart-section-heading history-heading">
              <div>
                <h3>Lịch sử đơn hàng</h3>
                <p>Theo dõi trạng thái món ngay tại đây</p>
              </div>
              <span className="history-count">{orders.length}</span>
            </div>
            <div className="history-tabs" role="tablist" aria-label="Lịch sử đơn hàng">
              <button type="button" role="tab" aria-selected={activeTab === 'current'} className={activeTab === 'current' ? 'active' : ''} onClick={() => onHistoryTabChange?.('current')}>
                Đang đặt ({currentOrders.length})
              </button>
              <button type="button" role="tab" aria-selected={activeTab === 'previous'} className={activeTab === 'previous' ? 'active' : ''} onClick={() => onHistoryTabChange?.('previous')}>
                Đơn cũ ({previousOrders.length})
              </button>
            </div>
            {historyError && <p className="voucher-error" role="status">{historyError}</p>}
            {historyLoading ? (
              <div className="history-empty">Đang tải lịch sử đơn hàng…</div>
            ) : shownOrders.length ? (
              <div className="order-history-list" key={activeTab}>
                {shownOrders.map(order => {
                  const editable = order.status === 'PENDING' && order.paymentStatus !== 'PAID';
                  const items = Array.isArray(order.items) ? order.items : [];
                  return (
                  <article className="order-history-card" key={order._id}>
                    <div className="order-history-topline">
                      <strong>Đơn #{String(order._id || '').slice(-6).toUpperCase()}</strong>
                      <span className={`order-status status-${String(order.status || '').toLowerCase()}`}>{orderStatus(order.status)}</span>
                    </div>
                    <ul className="order-line-list">
                      {items.map((item, index) => {
                        if (!item) return null;
                        const name = item.product?.name || item.name || 'Món ăn';
                        const line = `${order._id}-${order.itemsRevision ?? 0}-${index}`;
                        const editing = editingOrderLine === line;
                        const canEditToppings = editable && !item.drinkOptions && toppingEntries(item).length > 0;
                        return (
                          <li className="order-line" key={line}>
                            <h4>{item.quantity || 1} × {name}</h4>
                            <ItemDetails item={item} />
                            {canEditToppings && (
                              <div className="cart-item-actions">
                                <button type="button" className="cart-edit-btn" disabled={orderBusy} aria-expanded={editing}
                                  onClick={() => setEditingOrderLine(editing ? '' : line)}>Sửa topping</button>
                              </div>
                            )}
                            {canEditToppings && editing && (
                              <ItemEditor
                                item={item}
                                sent
                                busy={orderBusy}
                                onClose={() => setEditingOrderLine('')}
                                onSave={async ({ selectedToppings }) => {
                                  if (await onUpdateOrderToppings(order, index, selectedToppings)) setEditingOrderLine('');
                                }}
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    <div className="order-history-bottomline">
                      <time>{order.cdate ? new Date(order.cdate).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : ''}</time>
                      <strong>{money(order.total)}</strong>
                    </div>
                    {editable && onCancelOrder && (
                      <div className="order-history-actions">
                        <button
                          type="button"
                          className="order-cancel-button"
                          disabled={orderBusy}
                          onClick={() => onCancelOrder(order._id)}
                        >
                          {cancellingOrderId === order._id ? 'Đang huỷ…' : 'Huỷ đơn'}
                        </button>
                      </div>
                    )}
                  </article>
                  );
                })}
              </div>
            ) : (
              <div className="history-empty" key={activeTab}>{activeTab === 'current' ? 'Bạn chưa có đơn nào đang xử lý.' : 'Chưa có đơn hàng cũ.'}</div>
            )}
          </section>
        </div>

        <footer className="cart-modal-footer">
          <div className="cart-total-row"><span>Tạm tính</span><span>{money(subtotal)}</span></div>
          {discount > 0 && <div className="cart-total-row discount-row"><span>Ưu đãi {appliedVoucher?.code ? `(${appliedVoucher.code})` : ''}</span><span>−{money(discount)}</span></div>}
          <div className="cart-total-row grand-total-row"><strong>Tổng thanh toán</strong><strong>{money(total)}</strong></div>
          <button type="button" className="btn-submit-order" onClick={onSubmitOrder} disabled={cart.length === 0 || isSubmittingOrder || isApplyingVoucher || cart.some(item => item.cartItemId === editingCartId)}>
            {isSubmittingOrder ? 'Đang gửi đơn…' : `Gửi bếp · ${money(total)}`}
          </button>
        </footer>
      </>}
    </AnimatedDialog>
  );
}

export default CartModalComponent;
