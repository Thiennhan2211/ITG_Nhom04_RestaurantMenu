import React, { Component } from 'react';
import axios from 'axios';
import { NavLink } from 'react-router-dom';
import { getTableEntryUrl } from '../utils/customerAppUrl';
import { formatDateInput, getVietnamDateString, parseDateInput } from '../utils/vietnamDate';
import AnimatedList, { listExitDuration, prefersReducedMotion } from './AnimatedList';
import DateInput from './DateInput';
import '../css/ReceptionComponent.css';

const hours = Array.from({ length: 24 }, (_, value) => String(value).padStart(2, '0'));
const minutes = Array.from({ length: 60 }, (_, value) => String(value).padStart(2, '0'));
const emptyReservationForm = (serviceDate) => ({
  customerName: '', customerPhone: '', guests: '2', serviceDate: formatDateInput(serviceDate), hour: '', minute: ''
});

const normalizePersonName = (value) => String(value || '').normalize('NFC').trim().replace(/\s+/g, ' ');
const reservationNamePattern = /^[\p{L}\p{M}]+(?:[ '\u2019.-][\p{L}\p{M}]+)*$/u;
const isValidPersonName = (value) => {
  const name = normalizePersonName(value);
  const letters = name.replace(/[^\p{L}\p{M}]/gu, '');
  return name.length <= 100 && reservationNamePattern.test(name) && Array.from(letters).length >= 2;
};
const getReservedAt = (serviceDate, { hour, minute }) => new Date(`${serviceDate}T${hour}:${minute}:00+07:00`);
const getReservationFieldErrors = (form) => {
  const errors = {};
  const customerName = normalizePersonName(form.customerName);
  if (!customerName) errors.customerName = 'Vui lòng nhập tên khách hàng.';
  else if (!isValidPersonName(customerName)) {
    errors.customerName = 'Tên cần có ít nhất 2 chữ và không chứa số hoặc ký tự đặc biệt.';
  }

  if (!/^0\d{9}$/.test(String(form.customerPhone || ''))) {
    errors.customerPhone = 'Số điện thoại phải có 10 chữ số và bắt đầu bằng số 0.';
  }

  const serviceDate = parseDateInput(form.serviceDate);
  if (!serviceDate) errors.serviceDate = 'Vui lòng nhập ngày hợp lệ theo dạng dd/mm/yyyy.';
  else if (serviceDate < getVietnamDateString()) errors.serviceDate = 'Ngày đặt bàn không thể ở quá khứ.';

  if (!hours.includes(form.hour) || !minutes.includes(form.minute)) {
    errors.time = 'Vui lòng chọn giờ và phút đặt bàn.';
  } else if (serviceDate && getReservedAt(serviceDate, form).getTime() <= Date.now()) {
    errors.time = 'Giờ đặt bàn phải ở tương lai.';
  }

  const guests = Number(form.guests);
  if (!Number.isInteger(guests) || guests < 1 || guests > 4) {
    errors.guests = 'Số khách phải từ 1 đến 4 người.';
  }
  return errors;
};

const tableNumber = (value) => {
  const match = String(value || '').match(/\d+/);
  return match ? Number(match[0]) : 0;
};

const formatCurrency = (amount) => `${Number(amount || 0).toLocaleString('vi-VN')} ₫`;
const formatDrinkOptions = (options) => {
  if (!options) return '';
  const iceLabels = { normal: 'Đá thường', less: 'Ít đá', none: 'Không đá' };
  return `${iceLabels[options.ice] || iceLabels.normal} · ${Number(options.sugar ?? 100)}% đường`;
};
const toppingPrices = {
  'Rau thêm': 3000,
  'Mì thêm': 10000,
  'Đậu hũ thêm': 10000,
  'Nấm': 5000,
  'Chả chay': 5000
};
const formatTime = (value) => value
  ? new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Ho_Chi_Minh' })
  : '';
const getQrImageUrl = (url) => {
  const qrUrl = new URL('https://api.qrserver.com/v1/create-qr-code/');
  qrUrl.searchParams.set('size', '320x320');
  qrUrl.searchParams.set('margin', '8');
  qrUrl.searchParams.set('data', url);
  return qrUrl.toString();
};
const vietQrBankId = String(process.env.REACT_APP_VIETQR_BANK_ID || '').trim();
const vietQrAccountNumber = String(process.env.REACT_APP_VIETQR_ACCOUNT_NO || '').trim();
const vietQrAccountName = String(process.env.REACT_APP_VIETQR_ACCOUNT_NAME || '').trim();
const buildVietQrUrl = ({ amount, memo }) => {
  const bankId = encodeURIComponent(vietQrBankId);
  const accountNumber = encodeURIComponent(vietQrAccountNumber);
  const qrUrl = new URL(`https://img.vietqr.io/image/${bankId}-${accountNumber}-compact2.svg`);
  qrUrl.searchParams.set('amount', String(amount));
  qrUrl.searchParams.set('addInfo', memo);
  qrUrl.searchParams.set('accountName', vietQrAccountName);
  return qrUrl.toString();
};
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[character]));

class ReceptionComponent extends Component {
  constructor(props) {
    super(props);
    const today = getVietnamDateString();
    this.state = {
      tables: Array.from({ length: 12 }, (_, index) => ({
        id: index + 1,
        name: `Bàn ${String(index + 1).padStart(2, '0')}`,
        status: 'empty',
        guests: 0,
        time: '',
        note: '4 ghế'
      })),
      reservations: [],
      reservationDate: today,
      reservationDateInput: formatDateInput(today),
      serviceRequests: [],
      serviceRequestActions: {},
      serviceRequestsLoading: true,
      serviceRequestError: '',
      stats: { total: 12, occupied: 0, reserved: 0, empty: 12 },
      selectedTable: null,
      modal: '',
      billOrders: [],
      billLoading: false,
      savingReservation: false,
      completingReservation: false,
      confirmingPayment: false,
      paymentMethod: 'CASH',
      vietQrUrl: '',
      transferMemo: '',
      paymentQrLoaded: false,
      paymentQrError: '',
      error: '',
      activeTab: props.initialTab || 'service',
      customerForm: { name: '', phone: '', username: '', password: '', email: '', rating: '5', review: '' },
      customerFieldErrors: {},
      creatingCustomer: false,
      customerError: '',
      customerSuccess: '',
      invoice: null,
      tableEntryUrl: '',
      reservationForm: emptyReservationForm(today),
      reservationFieldErrors: {}
    };
  }

  serviceRequestTimers = new Map();
  serviceRequestFetchId = 0;
  latestServiceRequestFetchId = 0;
  tablesFetchId = 0;
  latestTablesFetchId = 0;

  componentDidUpdate(previousProps) {
    if (previousProps.initialTab !== this.props.initialTab) {
      this.setState({ activeTab: this.props.initialTab || 'service', customerError: '', customerSuccess: '' });
    }
  }

  componentDidMount() {
    this.isReceptionMounted = true;
    this.fetchReceptionData();
    this.timerID = setInterval(this.fetchReceptionData, 4000);
  }

  componentWillUnmount() {
    this.isReceptionMounted = false;
    this.latestServiceRequestFetchId = this.serviceRequestFetchId;
    this.latestTablesFetchId = this.tablesFetchId;
    clearInterval(this.timerID);
    this.serviceRequestTimers.forEach(timer => clearTimeout(timer));
    this.serviceRequestTimers.clear();
  }

  apiConfig = () => ({
    headers: { 'x-access-token': localStorage.getItem('token') }
  });


  fetchReceptionData = (date = this.state.reservationDate) => {
    this.fetchServiceRequests();
    const fetchId = ++this.tablesFetchId;
    axios.get(`/api/admin/tables-status?date=${encodeURIComponent(date)}`, this.apiConfig())
      .then((res) => {
        if (!this.isReceptionMounted || fetchId <= this.latestTablesFetchId || date !== this.state.reservationDate || !res.data?.success) return;
        this.latestTablesFetchId = fetchId;
        const tables = res.data.tables || [];
        const reservations = res.data.reservations || [];
        const occupied = tables.filter(table => table.status === 'occupied').length;
        const occupiedTableNumbers = new Set(tables.filter(table => table.status === 'occupied').map(table => table.id));
        const reservedTableNumbers = new Set(
          reservations.map(item => tableNumber(item.tableNo)).filter(id => !occupiedTableNumbers.has(id))
        );
        const reserved = reservedTableNumbers.size;
        const empty = Math.max(tables.length - occupied - reserved, 0);
        this.setState({
          tables,
          reservations,
          stats: { total: tables.length, occupied, reserved, empty }
        });
      })
      .catch((err) => console.error('Lỗi tải dữ liệu lễ tân:', err));
  };

  fetchServiceRequests = async () => {
    const fetchId = ++this.serviceRequestFetchId;
    try {
      const { data } = await axios.get('/api/admin/service-requests', this.apiConfig());
      if (!this.isReceptionMounted || fetchId <= this.latestServiceRequestFetchId) return;
      this.latestServiceRequestFetchId = fetchId;
      this.setState(({ serviceRequests, serviceRequestActions }) => {
        const pending = new Map((Array.isArray(data) ? data : []).map(request => [request._id, request]));
        const existing = serviceRequests.flatMap(request => {
          const next = pending.get(request._id);
          pending.delete(request._id);
          return (next || serviceRequestActions[request._id]) ? [next || request] : [];
        });
        return { serviceRequests: [...existing, ...pending.values()], serviceRequestsLoading: false, serviceRequestError: '' };
      });
    } catch (error) {
      if (this.isReceptionMounted && fetchId > this.latestServiceRequestFetchId) {
        this.latestServiceRequestFetchId = fetchId;
        this.setState({
          serviceRequestsLoading: false,
          serviceRequestError: error.response?.data?.message || 'Không thể tải yêu cầu phục vụ.'
        });
      }
    }
  };

  finishServiceRequest = (id, error = '') => {
    this.serviceRequestTimers.delete(id);
    this.setState(({ serviceRequests, serviceRequestActions }) => {
      const actions = { ...serviceRequestActions };
      delete actions[id];
      return {
        serviceRequests: error ? serviceRequests : serviceRequests.filter(request => request._id !== id),
        serviceRequestActions: actions,
        ...(error ? { serviceRequestError: error } : {})
      };
    });
  };

  resolveServiceRequest = async ({ _id: id }) => {
    if (this.state.serviceRequestActions[id]) return;
    this.setState(({ serviceRequestActions }) => ({
      serviceRequestActions: { ...serviceRequestActions, [id]: 'saving' },
      serviceRequestError: ''
    }));
    try {
      await axios.put(`/api/admin/service-requests/${id}/status`, { status: 'RESOLVED' }, this.apiConfig());
      if (!this.isReceptionMounted) return;
      // A poll started before this update could still contain the resolved request.
      this.latestServiceRequestFetchId = this.serviceRequestFetchId;
      if (prefersReducedMotion()) {
        this.finishServiceRequest(id);
        return;
      }
      this.setState(({ serviceRequestActions }) => ({
        serviceRequestActions: { ...serviceRequestActions, [id]: 'resolved' }
      }), () => {
        this.serviceRequestTimers.set(id, setTimeout(() => this.finishServiceRequest(id), listExitDuration));
      });
    } catch (error) {
      if (this.isReceptionMounted) {
        this.finishServiceRequest(id, error.response?.data?.message || 'Không thể cập nhật yêu cầu phục vụ.');
      }
    }
  };

  openTable = (table) => {
    this.setState({ selectedTable: table, error: '' });
    if (table.status === 'occupied') {
      this.setState({
        modal: 'bill', billLoading: true, billOrders: [], paymentMethod: 'CASH',
        vietQrUrl: '', transferMemo: '', paymentQrLoaded: false, paymentQrError: ''
      });
      axios.get(`/api/admin/tables/${table.id}/bill`, this.apiConfig())
        .then((res) => this.setState({ billOrders: res.data.orders || [], billLoading: false }))
        .catch((err) => this.setState({
          billLoading: false,
          error: err.response?.data?.message || 'Không thể tải hóa đơn bàn này.'
        }));
      return;
    }

    if (table.status === 'reserved') {
      this.setState({ modal: 'reservation-details' });
      return;
    }

    this.setState({
      modal: 'reserve',
      reservationForm: emptyReservationForm(this.state.reservationDate),
      reservationFieldErrors: {}
    });
  };

  handleReservationDateChange = (reservationDateInput) => {
    const reservationDate = parseDateInput(reservationDateInput);
    if (!reservationDate || reservationDate < getVietnamDateString() || reservationDate === this.state.reservationDate) {
      this.setState({ reservationDateInput });
      return;
    }
    this.setState({ reservationDate, reservationDateInput }, () => this.fetchReceptionData(reservationDate));
  };

  resetReservationDateInput = () => {
    this.setState(({ reservationDate }) => ({ reservationDateInput: formatDateInput(reservationDate) }));
  };

  openTableQr = (table) => {
    this.setState({
      selectedTable: table,
      tableEntryUrl: getTableEntryUrl(table.id),
      modal: 'table-qr',
      error: ''
    });
  };

  printTableQr = () => {
    const { selectedTable, tableEntryUrl } = this.state;
    if (!selectedTable || !tableEntryUrl) return;

    const printWindow = window.open('', '_blank', 'popup,width=720,height=900');
    if (!printWindow) {
      this.setState({ error: 'Trình duyệt đang chặn cửa sổ in. Hãy cho phép pop-up rồi thử lại.' });
      return;
    }

    const tableName = escapeHtml(selectedTable.name);
    const printDocument = `<!doctype html>
      <html lang="vi">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <title>Mã QR ${tableName}</title>
          <style>
            @page { size: A6 portrait; margin: 0; }
            * { box-sizing: border-box; }
            html, body { width: 105mm; height: 148mm; margin: 0; }
            body { color: #681823; font-family: Arial, sans-serif; }
            .sheet { display: flex; width: 105mm; height: 148mm; flex-direction: column; align-items: center; padding: 0 10mm 7mm; background: #f8f5f0; text-align: center; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
            .brand { display: flex; width: calc(100% + 20mm); min-height: 24mm; flex-direction: column; justify-content: center; margin: 0 -10mm; border-radius: 0 0 7mm 7mm; background: #681823; color: #fff; }
            .brand strong { font-size: 16pt; }
            .brand span { margin-top: 2mm; font-size: 8pt; }
            .qr-panel { display: flex; width: 100%; flex-direction: column; align-items: center; margin-top: 8mm; padding: 5mm 3mm 3mm; border-radius: 7mm; background: #fff; }
            h1 { margin: 0; font-size: 13pt; }
            .qr-image { display: block; width: 54mm; height: 54mm; margin: 4mm auto 1mm; image-rendering: pixelated; }
            .scan-hint { margin: 1mm 0 0; font-size: 8pt; font-weight: 700; }
            .caption { margin: 7mm 0 0; font-size: 9pt; font-weight: 700; }
            .table-name { margin-top: 3mm; font-size: 18pt; }
            .footer { margin-top: auto; color: #8a7d74; font-size: 8pt; line-height: 1.5; }
            @media screen { body { margin: 16px auto; } .sheet { box-shadow: 0 4px 20px #0002; } }
          </style>
        </head>
        <body>
          <main class="sheet">
            <header class="brand"><strong>Nhà hàng Văn Lang</strong><span>Vietnamese Restaurant</span></header>
            <section class="qr-panel">
              <h1>Quét mã để mở thực đơn</h1>
              <img id="table-qr-print-image" class="qr-image" alt="Mã QR thực đơn ${tableName}" />
              <p class="scan-hint">Dùng camera điện thoại để quét</p>
            </section>
            <p class="caption">Menu điện tử của chúng tôi</p>
            <strong class="table-name">${tableName}</strong>
            <footer class="footer">Nhà hàng Văn Lang<br />© 2026</footer>
          </main>
        </body>
      </html>`;

    printWindow.document.open();
    printWindow.document.write(printDocument);
    printWindow.document.close();
    printWindow.onafterprint = () => printWindow.close();

    const qrImage = printWindow.document.getElementById('table-qr-print-image');
    qrImage.addEventListener('load', () => {
      printWindow.focus();
      printWindow.print();
    }, { once: true });
    qrImage.addEventListener('error', () => {
      this.setState({ error: 'Không tải được mã QR để in. Vui lòng kiểm tra kết nối mạng rồi thử lại.' });
    }, { once: true });
    qrImage.src = getQrImageUrl(tableEntryUrl);
  };

  openReservation = (reservation) => {
    const id = tableNumber(reservation.tableNo);
    const table = this.state.tables.find(item => item.id === id) || {
      id,
      name: `Bàn ${String(id).padStart(2, '0')}`,
      status: 'reserved'
    };
    this.setState({ selectedTable: table, modal: 'reservation-details', error: '' });
  };

  closeModal = () => this.setState({
    modal: '', selectedTable: null, error: '', billOrders: [],
    vietQrUrl: '', transferMemo: '', paymentQrLoaded: false, paymentQrError: '',
    reservationFieldErrors: {}
  });

  prepareVietQr = () => {
    const { selectedTable } = this.state;
    const amount = Math.round(this.getBillTotal());
    if (!vietQrBankId || !vietQrAccountNumber || !vietQrAccountName) {
      this.setState({
        vietQrUrl: '', transferMemo: '', paymentQrLoaded: false,
        paymentQrError: 'Hãy cấu hình ngân hàng, số tài khoản và tên chủ tài khoản trong client-admin/.env.local rồi khởi động lại client.'
      });
      return;
    }
    if (!selectedTable || amount <= 0) {
      this.setState({ vietQrUrl: '', transferMemo: '', paymentQrLoaded: false, paymentQrError: 'Hóa đơn chưa có số tiền hợp lệ để tạo mã QR.' });
      return;
    }

    const memo = `VANLANG${selectedTable.id}${Date.now().toString().slice(-8)}`;
    this.setState({
      vietQrUrl: buildVietQrUrl({ amount, memo }),
      transferMemo: memo,
      paymentQrLoaded: false,
      paymentQrError: ''
    });
  };

  handlePaymentMethodChange = (event) => {
    const paymentMethod = event.target.value;
    this.setState({
      paymentMethod,
      error: '',
      vietQrUrl: '',
      transferMemo: '',
      paymentQrLoaded: false,
      paymentQrError: ''
    });
    if (paymentMethod === 'BANK_TRANSFER') this.prepareVietQr();
  };

  updateReservationForm = (event) => {
    const { name, value } = event.target;
    let nextValue = value;
    let fieldError = '';
    if (name === 'customerPhone') {
      const hasInvalidCharacters = /[^0-9\s()+-]/.test(value);
      const digits = value.replace(/\D/g, '');
      nextValue = digits.slice(0, 15);
      if (hasInvalidCharacters) fieldError = 'Số điện thoại chỉ được nhập bằng chữ số.';
      else if (digits.length > 10) fieldError = 'Số điện thoại phải có đúng 10 chữ số.';
      else if (nextValue.length === 10 && !/^0\d{9}$/.test(nextValue)) {
        fieldError = 'Số điện thoại phải bắt đầu bằng số 0.';
      }
    }
    this.setReservationField(name, nextValue, fieldError);
  };

  setReservationField = (name, value, error = '') => {
    const errorField = name === 'hour' || name === 'minute' ? 'time' : name;
    this.setState(state => ({
      reservationForm: { ...state.reservationForm, [name]: value },
      reservationFieldErrors: { ...state.reservationFieldErrors, [errorField]: error },
      error: ''
    }));
  };

  validateReservationField = (field) => {
    const fieldErrors = getReservationFieldErrors(this.state.reservationForm);
    this.setState(state => ({
      reservationFieldErrors: { ...state.reservationFieldErrors, [field]: fieldErrors[field] || '' }
    }));
  };

  createReservation = (event) => {
    event.preventDefault();
    const { selectedTable, reservationForm } = this.state;
    const reservationFieldErrors = getReservationFieldErrors(reservationForm);
    if (Object.values(reservationFieldErrors).some(Boolean)) {
      this.setState({ reservationFieldErrors, error: 'Vui lòng kiểm tra lại thông tin đặt bàn.' });
      return;
    }

    const serviceDate = parseDateInput(reservationForm.serviceDate);
    const reservedAt = getReservedAt(serviceDate, reservationForm);
    this.setState({ savingReservation: true, error: '' });
    axios.post('/api/admin/reservations', {
      tableNo: selectedTable.id,
      customerName: normalizePersonName(reservationForm.customerName),
      customerPhone: reservationForm.customerPhone,
      guests: Number(reservationForm.guests),
      reservedAt: reservedAt.toISOString(),
      serviceDate
    }, this.apiConfig())
      .then(() => {
        this.setState({
          modal: '', selectedTable: null, savingReservation: false,
          reservationDate: serviceDate, reservationDateInput: formatDateInput(serviceDate), reservationFieldErrors: {}
        }, () => this.fetchReceptionData(serviceDate));
      })
      .catch((err) => this.setState({
        savingReservation: false,
        error: err.response?.data?.message || 'Không thể lưu lịch đặt bàn lúc này.'
      }));
  };

  completeReservation = (reservationId) => {
    if (!reservationId || this.state.completingReservation) return;
    this.setState({ completingReservation: true, error: '' });
    axios.put(`/api/admin/reservations/${reservationId}/complete`, {}, this.apiConfig())
      .then(() => {
        this.setState({ modal: '', selectedTable: null, completingReservation: false });
        this.fetchReceptionData();
      })
      .catch((err) => this.setState({
        completingReservation: false,
        error: err.response?.data?.message || 'Không thể cập nhật lịch đặt bàn lúc này.'
      }));
  };

  getOrderTotal = (order) => Number(order.total) || (order.items || []).reduce((sum, item) => {
    const toppingTotal = item.toppingTotal != null
      ? Number(item.toppingTotal)
      : Object.entries(item.selectedToppings || {}).reduce(
        (toppingSum, [name, quantity]) => toppingSum + (toppingPrices[name] || 0) * Number(quantity || 0), 0
      );
    const unitPrice = Number(item.price || item.product?.price || 0) + toppingTotal;
    return sum + unitPrice * Number(item.quantity || 0);
  }, 0);

  getBillTotal = () => this.state.billOrders.reduce((sum, order) => sum + this.getOrderTotal(order), 0);

  updateCustomerForm = (event) => {
    const { name, value } = event.target;
    let nextValue = value;
    let fieldError = '';
    if (name === 'phone') {
      const hasInvalidCharacters = /[^0-9\s()+-]/.test(value);
      const digits = value.replace(/\D/g, '');
      nextValue = digits.slice(0, 15);
      if (hasInvalidCharacters) fieldError = 'Số điện thoại chỉ được nhập bằng chữ số.';
      else if (digits.length > 10) fieldError = 'Số điện thoại phải có đúng 10 chữ số.';
      else if (nextValue.length === 10 && !/^0\d{9}$/.test(nextValue)) {
        fieldError = 'Số điện thoại phải bắt đầu bằng số 0.';
      }
    }
    this.setState(state => ({
      customerForm: { ...state.customerForm, [name]: nextValue },
      customerFieldErrors: { ...state.customerFieldErrors, [name]: fieldError },
      customerError: '',
      customerSuccess: ''
    }));
  };

  validateCustomerField = (field) => {
    const { customerForm } = this.state;
    let error = '';
    if (field === 'name' && !isValidPersonName(customerForm.name)) {
      error = 'Vui lòng nhập họ tên hợp lệ, gồm ít nhất 2 chữ.';
    } else if (field === 'phone' && !/^0\d{9}$/.test(String(customerForm.phone || ''))) {
      error = 'Số điện thoại phải có đúng 10 chữ số và bắt đầu bằng số 0.';
    }
    this.setState(state => ({ customerFieldErrors: { ...state.customerFieldErrors, [field]: error } }));
  };

  createCustomerAccount = (event) => {
    event.preventDefault();
    const { customerForm } = this.state;
    const customerFieldErrors = {};
    if (!isValidPersonName(customerForm.name)) {
      customerFieldErrors.name = 'Vui lòng nhập họ tên hợp lệ, gồm ít nhất 2 chữ.';
    }
    if (!/^0\d{9}$/.test(String(customerForm.phone || ''))) {
      customerFieldErrors.phone = 'Số điện thoại phải có đúng 10 chữ số và bắt đầu bằng số 0.';
    }
    if (Object.keys(customerFieldErrors).length > 0) {
      this.setState({
        customerFieldErrors,
        customerError: 'Vui lòng sửa các thông tin được đánh dấu trước khi tạo tài khoản.'
      });
      return;
    }
    this.setState({ creatingCustomer: true, customerError: '', customerSuccess: '' });
    axios.post('/api/admin/reception/customers', {
      ...customerForm,
      name: normalizePersonName(customerForm.name),
      phone: String(customerForm.phone).replace(/\D/g, ''),
      rating: Number(customerForm.rating)
    }, this.apiConfig())
      .then((response) => {
        this.setState({
          creatingCustomer: false,
          customerSuccess: `Đã tạo tài khoản cho ${response.data?.customer?.name || customerForm.name}. Nhớ gửi tên đăng nhập và mật khẩu cho khách.`,
          customerForm: { name: '', phone: '', username: '', password: '', email: '', rating: '5', review: '' },
          customerFieldErrors: {}
        });
      })
      .catch((error) => this.setState({
        creatingCustomer: false,
        customerError: error.response?.data?.message || 'Không thể tạo tài khoản khách lúc này.'
      }));
  };

  printInvoice = () => {
    const { invoice } = this.state;
    if (!invoice) return;
    const printWindow = window.open('', '_blank', 'popup,width=760,height=900');
    if (!printWindow) {
      this.setState({ error: 'Trình duyệt đang chặn cửa sổ in. Hãy cho phép pop-up rồi thử lại.' });
      return;
    }
    const rows = invoice.orders.map(order => {
      const itemRows = (order.items || []).map(item => {
      const name = escapeHtml(item.product?.name || 'Món ăn');
      const extras = Object.entries(item.selectedToppings || {}).map(([label, count]) => `${escapeHtml(label)} × ${Number(count)}`).join(', ');
      const notes = [extras, item.drinkOptions ? formatDrinkOptions(item.drinkOptions) : '', item.note || ''].filter(Boolean).map(escapeHtml).join(' · ');
      const quantity = Number(item.quantity || 0);
      const toppingTotal = item.toppingTotal != null ? Number(item.toppingTotal) : Object.entries(item.selectedToppings || {}).reduce((sum, [label, count]) => sum + (toppingPrices[label] || 0) * Number(count || 0), 0);
      const lineTotal = (Number(item.price || item.product?.price || 0) + toppingTotal) * quantity;
        return `<tr><td><strong>${name}</strong>${notes ? `<small>${notes}</small>` : ''}</td><td>${quantity}</td><td>${formatCurrency(lineTotal)}</td></tr>`;
      }).join('');
      const discount = Number(order.discount || 0);
      const discountRow = discount > 0
        ? `<tr><td>Ưu đãi${order.voucherCode ? ` · ${escapeHtml(order.voucherCode)}` : ''}</td><td></td><td>−${formatCurrency(discount)}</td></tr>`
        : '';
      return `${itemRows}${discountRow}`;
    }).join('');
    const method = invoice.paymentMethod === 'CASH' ? 'Tiền mặt' : invoice.paymentMethod === 'MOMO_QR' ? 'MoMo QR' : 'Chuyển khoản VietQR';
    const printDocument = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Hóa đơn ${escapeHtml(invoice.invoiceNo)}</title><style>
      *{box-sizing:border-box}body{margin:0;padding:28px;color:#302223;font:14px/1.5 Arial,sans-serif}.receipt{max-width:620px;margin:0 auto;padding:30px;border:1px solid #eadeda;border-radius:18px}.brand{text-align:center;padding-bottom:18px;border-bottom:1px dashed #efd8dc}.brand h1{margin:0;color:#681823;font-size:23px}.brand p{margin:5px 0 0;color:#807370}.meta{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin:20px 0}.meta span{color:#807370}table{width:100%;border-collapse:collapse}th,td{padding:11px 6px;border-bottom:1px solid #f0e6e3;text-align:left;vertical-align:top}th{color:#807370;font-size:11px;text-transform:uppercase}td small{display:block;margin-top:3px;color:#807370}.total{display:flex;justify-content:space-between;margin-top:18px;padding-top:14px;border-top:1px dashed #efd8dc;color:#681823;font-size:18px;font-weight:700}.footer{margin-top:22px;text-align:center;color:#807370}@media print{body{padding:0}.receipt{max-width:none;border:0;border-radius:0}}
    </style></head><body><main class="receipt"><header class="brand"><h1>Nhà hàng Văn Lang</h1><p>HÓA ĐƠN THANH TOÁN</p></header><section class="meta"><div><span>Mã hóa đơn</span><br><strong>${escapeHtml(invoice.invoiceNo)}</strong></div><div><span>Thời gian</span><br><strong>${new Date(invoice.paidAt).toLocaleString('vi-VN')}</strong></div><div><span>Bàn</span><br><strong>${escapeHtml(invoice.tableName)}</strong></div><div><span>Thanh toán</span><br><strong>${method}</strong></div></section><table><thead><tr><th>Món ăn</th><th>SL</th><th>Thành tiền</th></tr></thead><tbody>${rows}</tbody></table><div class="total"><span>Tổng thanh toán</span><span>${formatCurrency(invoice.total)}</span></div><p class="footer">Cảm ơn quý khách và hẹn gặp lại!</p></main></body></html>`;
    printWindow.document.open();
    printWindow.document.write(printDocument);
    printWindow.document.close();
    printWindow.onafterprint = () => printWindow.close();
    setTimeout(() => { printWindow.focus(); printWindow.print(); }, 250);
  };

  confirmPayment = () => {
    const { selectedTable, paymentMethod } = this.state;
    if (this.state.confirmingPayment || !selectedTable || this.state.billOrders.length === 0) return;
    if (paymentMethod === 'BANK_TRANSFER' && (!this.state.vietQrUrl || !this.state.paymentQrLoaded)) {
      this.setState({ error: this.state.paymentQrError || 'Mã QR chuyển khoản chưa tải xong.' });
      return;
    }
    const invoice = {
      invoiceNo: `VL-${Date.now().toString().slice(-8)}`,
      tableName: selectedTable.name,
      orders: this.state.billOrders,
      total: this.getBillTotal(),
      paymentMethod,
      paidAt: new Date()
    };
    const firstOrder = this.state.billOrders[0];
    const firstName = firstOrder.customerName || firstOrder.customer?.name || '';
    const firstPhone = firstOrder.customerPhone || firstOrder.customer?.phone || '';
    this.setState({ confirmingPayment: true, error: '' });
    axios.put(`/api/admin/tables/${selectedTable.id}/checkout`, { paymentMethod }, this.apiConfig())
      .then(() => {
        this.setState(state => ({
          modal: 'invoice', invoice, selectedTable: null, billOrders: [], confirmingPayment: false,
          customerForm: { ...state.customerForm, name: firstName, phone: firstPhone },
          customerFieldErrors: {}
        }));
        this.fetchReceptionData();
      })
      .catch((err) => this.setState({
        confirmingPayment: false,
        error: err.response?.data?.message || 'Không thể xác nhận thanh toán lúc này.'
      }));
  };

  renderTableStatus = (table) => {
    if (table.status === 'occupied') return 'Đang có khách';
    if (table.status === 'reserved') return `Đặt trước lúc ${formatTime(table.time)}`;
    return 'Bàn trống';
  };

  render() {
    const {
      tables, reservations, stats, selectedTable, modal, billOrders, billLoading,
      savingReservation, completingReservation, confirmingPayment, error, reservationForm,
      reservationDateInput, reservationFieldErrors,
      serviceRequests, serviceRequestActions, serviceRequestsLoading, serviceRequestError, tableEntryUrl, activeTab,
      customerForm, customerFieldErrors, creatingCustomer, customerError, customerSuccess, invoice, paymentMethod,
      vietQrUrl, transferMemo, paymentQrLoaded, paymentQrError
    } = this.state;
    const selectedReservation = selectedTable && reservations.find(
      item => tableNumber(item.tableNo) === selectedTable.id
    );
    return (
      <div className="reception-container">
        <h2 className="reception-title">Quầy lễ tân</h2>
        <nav className="reception-tabs" aria-label="Tác vụ lễ tân">
          <NavLink to="/admin/reception" end className={({ isActive }) => isActive ? 'reception-tab active' : 'reception-tab'}>Bàn &amp; đặt chỗ</NavLink>
          <NavLink to="/admin/reception/customers" className={({ isActive }) => isActive ? 'reception-tab active' : 'reception-tab'}>Tạo tài khoản khách</NavLink>
        </nav>

        {activeTab === 'customers' ? (
          <section className="reception-customer-panel">
            <div className="reception-customer-intro">
              <span className="reception-form-icon">♙</span>
              <div><h3>Đăng ký thành viên</h3><p>Thu thập thông tin và cảm nhận của khách sau bữa ăn.</p></div>
            </div>
            {customerError && <div className="reception-error" role="alert">{customerError}</div>}
            {customerSuccess && <div className="reception-success" role="status">{customerSuccess}</div>}
            <form className="reception-customer-form" onSubmit={this.createCustomerAccount}>
              <label>
                Họ và tên
                <input
                  name="name"
                  type="text"
                  value={customerForm.name}
                  onChange={this.updateCustomerForm}
                  onBlur={() => this.validateCustomerField('name')}
                  required
                  maxLength="100"
                  autoComplete="name"
                  aria-invalid={Boolean(customerFieldErrors.name)}
                  aria-describedby="reception-customer-name-error"
                  placeholder="Nguyễn Văn A"
                />
                {customerFieldErrors.name && <span id="reception-customer-name-error" className="reception-customer-field-error" role="alert">{customerFieldErrors.name}</span>}
              </label>
              <label>
                Số điện thoại
                <input
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  value={customerForm.phone}
                  onChange={this.updateCustomerForm}
                  onBlur={() => this.validateCustomerField('phone')}
                  required
                  maxLength="15"
                  autoComplete="tel-national"
                  pattern="0[0-9]{9}"
                  title="Nhập 10 chữ số, bắt đầu bằng số 0."
                  aria-invalid={Boolean(customerFieldErrors.phone)}
                  aria-describedby="reception-customer-phone-error"
                  placeholder="0912345678"
                />
                {customerFieldErrors.phone && <span id="reception-customer-phone-error" className="reception-customer-field-error" role="alert">{customerFieldErrors.phone}</span>}
              </label>
              <label>Tên đăng nhập<input name="username" value={customerForm.username} onChange={this.updateCustomerForm} required maxLength="60" autoComplete="username" /></label>
              <label>Mật khẩu khởi tạo<input name="password" type="password" value={customerForm.password} onChange={this.updateCustomerForm} required minLength="6" autoComplete="new-password" /></label>
              <label>Email <span>(không bắt buộc)</span><input name="email" type="email" value={customerForm.email} onChange={this.updateCustomerForm} maxLength="150" autoComplete="email" /></label>
              <label>Đánh giá<select name="rating" value={customerForm.rating} onChange={this.updateCustomerForm}><option value="5">★★★★★ · Rất hài lòng</option><option value="4">★★★★☆ · Hài lòng</option><option value="3">★★★☆☆ · Bình thường</option><option value="2">★★☆☆☆ · Chưa hài lòng</option><option value="1">★☆☆☆☆ · Cần cải thiện</option></select></label>
              <label className="reception-review-field">Góp ý của khách<textarea name="review" value={customerForm.review} onChange={this.updateCustomerForm} maxLength="1000" rows="4" placeholder="Ghi lại món ăn, dịch vụ hoặc trải nghiệm khách muốn chia sẻ..." /></label>
              <div className="reception-form-footer"><p>Tài khoản mới sẽ dùng được ngay sau khi tạo. Hãy gửi tên đăng nhập và mật khẩu cho khách.</p><button className="button-primary" type="submit" disabled={creatingCustomer}>{creatingCustomer ? 'Đang tạo tài khoản…' : 'Tạo tài khoản khách'}</button></div>
            </form>
          </section>
        ) : (
          <>

        <section className="service-requests-section" aria-labelledby="service-requests-title">
          <div className="service-requests-heading">
            <div className="service-requests-heading-main">
              <span className="service-request-bell" aria-hidden="true" />
              <div>
                <h3 id="service-requests-title">Yêu cầu phục vụ</h3>
                <p>Cập nhật tự động</p>
              </div>
            </div>
            <span className="service-request-count" role="status">
              {serviceRequests.filter(request => serviceRequestActions[request._id] !== 'resolved').length} đang chờ
            </span>
          </div>
          {serviceRequestError && <div className="service-request-error" role="alert">{serviceRequestError}</div>}
          <AnimatedList as="ul" className="service-request-list">
              {serviceRequests.map(request => {
                const action = serviceRequestActions[request._id];
                return (
                  <li className="service-request-card" data-request-id={request._id} data-action={action} key={request._id}>
                    <div className="service-request-meta">
                      <span className="service-request-table">{request.tableNo}</span>
                      {request.cdate && <time dateTime={request.cdate}>{formatTime(request.cdate)}</time>}
                    </div>
                    <h4 className="service-request-content">{request.content}</h4>
                    <button
                      type="button"
                      className="service-request-resolve"
                      disabled={Boolean(action)}
                      onClick={() => this.resolveServiceRequest(request)}
                    >
                      <span className="service-request-action-icon" aria-hidden="true">{action === 'saving' ? '' : '✓'}</span>
                      {action === 'saving' ? 'Đang cập nhật…' : action === 'resolved' ? 'Hoàn tất' : 'Đã xử lý'}
                    </button>
                  </li>
                );
              })}
              {serviceRequests.length === 0 && !serviceRequestError && (
                <li className="service-request-empty">
                  {serviceRequestsLoading ? 'Đang tải yêu cầu…' : 'Chưa có yêu cầu nào đang chờ.'}
                </li>
              )}
          </AnimatedList>
        </section>

        <div className="reception-stats">
          <div className="stat-card">
            <div className="stat-label">Tổng số bàn</div>
            <div className="stat-value">{stats.total} Bàn</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Bàn đang có khách</div>
            <div className="stat-value occupied">{stats.occupied} Bàn</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Bàn đã đặt theo ngày</div>
            <div className="stat-value reserved">{stats.reserved} Bàn</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Bàn còn trống</div>
            <div className="stat-value empty">{stats.empty} Bàn</div>
          </div>
        </div>

        <div className="reception-content">
          <section className="table-map-section">
            <h3>Sơ Đồ Bàn Trực Quan ({stats.total} Bàn)</h3>
            <div className="table-grid">
              {tables.map(table => (
                <div className="table-card" key={table.id}>
                  <button
                    type="button"
                    className={`table-box ${table.status}`}
                    onClick={() => this.openTable(table)}
                    aria-label={`${table.name}, ${this.renderTableStatus(table)}. Bấm để xem thao tác.`}
                  >
                    <span className="table-name">{table.name}</span>
                    <span className="table-status-text" key={table.status}>{this.renderTableStatus(table)}</span>
                    <span className="table-note">{table.note || '4 ghế'}</span>
                    {table.status === 'occupied' && <span className="table-action-hint">Bấm để tính tiền</span>}
                    {table.status === 'reserved' && <span className="table-action-hint">Bấm để xem lịch đặt</span>}
                    {table.status === 'empty' && <span className="table-action-hint">Bấm để đặt bàn</span>}
                  </button>
                  <button type="button" className="table-qr-button" onClick={() => this.openTableQr(table)}>
                    Link &amp; mã QR
                  </button>
                </div>
              ))}
            </div>
          </section>

          <section className="reservation-section">
            <div className="reservation-section-heading">
              <h3>Lịch đặt bàn</h3>
              <div className="reservation-date-filter">
                <label htmlFor="reservation-view-date">Ngày xem</label>
                <DateInput
                  id="reservation-view-date"
                  value={reservationDateInput}
                  min={getVietnamDateString()}
                  onChange={this.handleReservationDateChange}
                  onBlur={this.resetReservationDateInput}
                />
              </div>
            </div>
            <AnimatedList className="reservation-list">
              {reservations.length > 0 ? reservations.map(reservation => (
                <button
                  type="button"
                  key={reservation._id || reservation.id}
                  className="reservation-item reservation-item-button"
                  aria-label={`Xem lịch đặt bàn của ${reservation.customerName} tại bàn ${tableNumber(reservation.tableNo)}`}
                  onClick={() => this.openReservation(reservation)}
                >
                  <span className="reservation-summary">
                    <span className="reservation-info-name">{reservation.customerName}</span>
                    <span className="reservation-info-detail">
                      Bàn {String(tableNumber(reservation.tableNo)).padStart(2, '0')} · {reservation.guests} người
                    </span>
                    <span className="reservation-info-detail">{reservation.customerPhone}</span>
                    <span className="reservation-info-hint">Bấm để xem hoặc kết thúc lịch đặt bàn</span>
                  </span>
                  <span className="reservation-time-badge">{formatTime(reservation.reservedAt)}</span>
                </button>
              )) : <div className="no-reservation">Chưa có lịch đặt bàn nào.</div>}
            </AnimatedList>
          </section>
        </div>
          </>
        )}

        {modal && (
          <div className="reception-modal-backdrop" onMouseDown={(event) => {
            if (event.target === event.currentTarget) this.closeModal();
          }}>
            <section className="reception-modal" role="dialog" aria-modal="true">
              <button type="button" className="modal-close" onClick={this.closeModal} aria-label="Đóng">×</button>

              {modal === 'bill' && (
                <>
                  <h3>Tính tiền · {selectedTable?.name}</h3>
                  {billLoading ? <p className="modal-muted">Đang tải hóa đơn...</p> : (
                    <>
                      {billOrders.length === 0 ? <p className="modal-muted">Bàn này chưa có đơn hàng cần thanh toán.</p> : (
                        <div className="bill-order-list">
                          {billOrders.map(order => (
                            <article className="bill-order" key={order._id}>
                              <div className="bill-order-heading">
                                <div>
                                  <strong>Đơn #{order._id.slice(-6).toUpperCase()}</strong>
                                  <div className="bill-customer">
                                    {order.customerName || 'Khách tại bàn'}{order.customerPhone ? ` · ${order.customerPhone}` : ''}
                                  </div>
                                </div>
                                <span>{formatTime(order.cdate)}</span>
                              </div>
                              <div className="bill-items">
                                {(order.items || []).map((item, index) => {
                                  const quantity = Number(item.quantity || 0);
                                  const toppingTotal = item.toppingTotal != null
                                    ? Number(item.toppingTotal)
                                    : Object.entries(item.selectedToppings || {}).reduce(
                                      (sum, [name, count]) => sum + (toppingPrices[name] || 0) * Number(count || 0), 0
                                    );
                                  const unitPrice = Number(item.price || item.product?.price || 0) + toppingTotal;
                                  return (
                                    <div className="bill-item" key={`${order._id}-${index}`}>
                                      <div>
                                        <strong>{item.product?.name || 'Món ăn'} × {quantity}</strong>
                                        {item.selectedToppings && Object.keys(item.selectedToppings).length > 0 && (
                                          <div className="bill-item-note">
                                            Món thêm: {Object.entries(item.selectedToppings).map(([name, count]) => `${name} × ${count}`).join(', ')}
                                          </div>
                                        )}
                                        {item.drinkOptions && <div className="bill-item-note">{formatDrinkOptions(item.drinkOptions)}</div>}
                                        {item.note && <div className="bill-item-note">Ghi chú: {item.note}</div>}
                                      </div>
                                      <span>{formatCurrency(unitPrice * quantity)}</span>
                                    </div>
                                  );
                                })}
                              </div>
                              <div className="bill-order-total">
                                <span>Tạm tính đơn này</span><strong>{formatCurrency(this.getOrderTotal(order))}</strong>
                              </div>
                            </article>
                          ))}
                        </div>
                      )}
                      <div className="bill-grand-total">
                        <span>Tổng cần thanh toán</span><strong>{formatCurrency(this.getBillTotal())}</strong>
                      </div>
                      <label className="bill-payment-method">
                        Phương thức thanh toán
                        <select value={paymentMethod} onChange={this.handlePaymentMethodChange}>
                          <option value="CASH">Tiền mặt</option>
                          <option value="BANK_TRANSFER">Chuyển khoản · VietQR</option>
                        </select>
                      </label>
                      {paymentMethod === 'BANK_TRANSFER' && (
                        <section className="bank-transfer-panel" aria-live="polite">
                          <div className="bank-transfer-heading">
                            <strong>Quét VietQR để chuyển khoản</strong>
                            <span>{formatCurrency(this.getBillTotal())}</span>
                          </div>
                          {paymentQrError ? (
                            <p className="payment-qr-error" role="alert">{paymentQrError}</p>
                          ) : (
                            <img
                              className="bank-transfer-qr"
                              src={vietQrUrl}
                              alt={`VietQR chuyển ${formatCurrency(this.getBillTotal())}`}
                              onLoad={() => this.setState({ paymentQrLoaded: true })}
                              onError={() => this.setState({ paymentQrLoaded: false, paymentQrError: 'Không tải được VietQR. Kiểm tra kết nối mạng và thông tin ngân hàng trong .env.local.' })}
                            />
                          )}
                          {transferMemo && <div className="bank-transfer-details"><span>Nội dung chuyển khoản</span><strong>{transferMemo}</strong></div>}
                          <p className="bank-transfer-hint">Khách quét bằng ứng dụng ngân hàng. Lễ tân kiểm tra tiền đã vào tài khoản rồi mới xác nhận thanh toán.</p>
                        </section>
                      )}
                    </>
                  )}
                  {error && <div className="reception-error">{error}</div>}
                  <div className="modal-actions">
                    <button type="button" className="button-secondary" onClick={this.closeModal}>Đóng</button>
                    <button
                      type="button"
                      className="button-primary reception-action"
                      disabled={billLoading || billOrders.length === 0 || confirmingPayment || (paymentMethod === 'BANK_TRANSFER' && (!vietQrUrl || !paymentQrLoaded))}
                      onClick={this.confirmPayment}
                    >
                      {confirmingPayment && <span className="action-spinner" aria-hidden="true" />}
                      {confirmingPayment ? 'Đang xác nhận…' : 'Xác nhận đã nhận tiền'}
                    </button>
                  </div>
                </>
              )}

              {modal === 'invoice' && invoice && (
                <div className="invoice-confirmation">
                  <div className="invoice-success-icon" aria-hidden="true">✓</div>
                  <span className="invoice-kicker">THANH TOÁN THÀNH CÔNG</span>
                  <h3>Hóa đơn đã sẵn sàng</h3>
                  <p className="modal-muted">{invoice.invoiceNo} · {invoice.tableName} · {new Date(invoice.paidAt).toLocaleString('vi-VN')}</p>
                  {error && <div className="reception-error" role="alert">{error}</div>}
                  <div className="invoice-total"><span>Đã nhận</span><strong>{formatCurrency(invoice.total)}</strong></div>
                  <div className="invoice-actions">
                    <button type="button" className="button-secondary" onClick={this.closeModal}>Đóng</button>
                    <button type="button" className="button-primary" onClick={this.printInvoice}>In hóa đơn</button>
                  </div>
                  <NavLink className="invoice-register-link" to="/admin/reception/customers" onClick={() => this.setState({ modal: '', activeTab: 'customers' })}>Tạo tài khoản và ghi nhận đánh giá của khách →</NavLink>
                </div>
              )}

              {modal === 'reserve' && (
                <>
                  <h3>Đặt bàn trước · {selectedTable?.name}</h3>
                  <p className="modal-muted">Chọn ngày, giờ và nhập đúng thông tin khách hàng. Bàn chuyển màu trong 2 giờ trước giờ hẹn.</p>
                  <form className="reservation-form" onSubmit={this.createReservation}>
                    <label>
                      Tên khách hàng
                      <input
                        name="customerName"
                        type="text"
                        value={reservationForm.customerName}
                        onChange={this.updateReservationForm}
                        onBlur={() => this.validateReservationField('customerName')}
                        required
                        maxLength="100"
                        autoComplete="name"
                        aria-invalid={Boolean(reservationFieldErrors.customerName)}
                        aria-describedby="reservation-name-error"
                        placeholder="Nguyễn Văn A"
                      />
                      {reservationFieldErrors.customerName && <span id="reservation-name-error" className="reservation-field-error" role="alert">{reservationFieldErrors.customerName}</span>}
                    </label>
                    <label>
                      Số điện thoại
                      <input
                        name="customerPhone"
                        type="tel"
                        inputMode="numeric"
                        value={reservationForm.customerPhone}
                        onChange={this.updateReservationForm}
                        onBlur={() => this.validateReservationField('customerPhone')}
                        required
                        maxLength="15"
                        autoComplete="tel-national"
                        pattern="0[0-9]{9}"
                        title="Nhập 10 chữ số, bắt đầu bằng số 0."
                        aria-invalid={Boolean(reservationFieldErrors.customerPhone)}
                        aria-describedby="reservation-phone-error"
                        placeholder="0912345678"
                      />
                      {reservationFieldErrors.customerPhone && <span id="reservation-phone-error" className="reservation-field-error" role="alert">{reservationFieldErrors.customerPhone}</span>}
                    </label>
                    <div className="reservation-date-field">
                      <label htmlFor="reservation-service-date">Ngày đặt bàn</label>
                      <DateInput
                        id="reservation-service-date"
                        value={reservationForm.serviceDate}
                        min={getVietnamDateString()}
                        onChange={(value) => this.setReservationField('serviceDate', value)}
                        onBlur={() => this.validateReservationField('serviceDate')}
                        required
                        aria-invalid={Boolean(reservationFieldErrors.serviceDate)}
                        aria-describedby="reservation-date-error"
                      />
                      {reservationFieldErrors.serviceDate && <span id="reservation-date-error" className="reservation-field-error" role="alert">{reservationFieldErrors.serviceDate}</span>}
                    </div>
                    <div className="reservation-form-row">
                      <label>
                        Số khách
                        <input
                          name="guests"
                          type="number"
                          min="1"
                          max="4"
                          value={reservationForm.guests}
                          onChange={this.updateReservationForm}
                          onBlur={() => this.validateReservationField('guests')}
                          required
                          aria-invalid={Boolean(reservationFieldErrors.guests)}
                          aria-describedby="reservation-guests-error"
                        />
                        {reservationFieldErrors.guests && <span id="reservation-guests-error" className="reservation-field-error" role="alert">{reservationFieldErrors.guests}</span>}
                      </label>
                      <div
                        className="reservation-time-field"
                        role="group"
                        aria-labelledby="reservation-time-label"
                        onBlur={(event) => {
                          if (!event.currentTarget.contains(event.relatedTarget)) this.validateReservationField('time');
                        }}
                      >
                        <span id="reservation-time-label">Giờ đặt</span>
                        <div className="reservation-time-selects">
                          <select
                            name="hour"
                            value={reservationForm.hour}
                            onChange={this.updateReservationForm}
                            required
                            aria-label="Giờ"
                            aria-invalid={Boolean(reservationFieldErrors.time)}
                            aria-describedby="reservation-time-error"
                          >
                            <option value="">Giờ</option>
                            {hours.map(hour => <option key={hour} value={hour}>{hour}</option>)}
                          </select>
                          <span aria-hidden="true">:</span>
                          <select
                            name="minute"
                            value={reservationForm.minute}
                            onChange={this.updateReservationForm}
                            required
                            aria-label="Phút"
                            aria-invalid={Boolean(reservationFieldErrors.time)}
                            aria-describedby="reservation-time-error"
                          >
                            <option value="">Phút</option>
                            {minutes.map(minute => <option key={minute} value={minute}>{minute}</option>)}
                          </select>
                        </div>
                        {reservationFieldErrors.time && <span id="reservation-time-error" className="reservation-field-error" role="alert">{reservationFieldErrors.time}</span>}
                      </div>
                    </div>
                    {error && <div className="reception-error">{error}</div>}
                    <div className="modal-actions">
                      <button type="button" className="button-secondary" onClick={this.closeModal}>Hủy</button>
                      <button type="submit" className="button-primary" disabled={savingReservation}>
                        {savingReservation ? 'Đang lưu...' : 'Xác nhận đặt bàn'}
                      </button>
                    </div>
                  </form>
                </>
              )}

              {modal === 'reservation-details' && (
                <>
                  <h3>Thông tin đặt bàn · {selectedTable?.name}</h3>
                  {selectedReservation ? (
                    <div className="reservation-details">
                      <p><strong>Khách hàng:</strong> {selectedReservation.customerName}</p>
                      <p><strong>Số điện thoại:</strong> {selectedReservation.customerPhone}</p>
                      <p><strong>Số khách:</strong> {selectedReservation.guests}</p>
                      <p><strong>Ngày đặt:</strong> {formatDateInput(selectedReservation.serviceDate)}</p>
                      <p><strong>Giờ đặt:</strong> {formatTime(selectedReservation.reservedAt)}</p>
                    </div>
                  ) : <p className="modal-muted">Không tìm thấy thông tin lịch đặt bàn.</p>}
                  {error && <div className="reception-error">{error}</div>}
                  <div className="modal-actions">
                    <button type="button" className="button-secondary" onClick={this.closeModal}>Đóng</button>
                    <button
                      type="button"
                      className="button-primary reception-action"
                      disabled={!selectedReservation || completingReservation}
                      onClick={() => this.completeReservation(selectedReservation?._id)}
                    >
                      {completingReservation && <span className="action-spinner" aria-hidden="true" />}
                      {completingReservation ? 'Đang cập nhật…' : 'Khách đã dùng xong'}
                    </button>
                  </div>
                </>
              )}

              {modal === 'table-qr' && selectedTable && (
                <div className="table-qr-content">
                  <h3 className="table-qr-screen-title">Mã QR · {selectedTable.name}</h3>
                  <p className="modal-muted">Khách quét mã này để mở thực đơn đúng bàn.</p>
                  <img
                    className="table-qr-screen-image"
                    src={getQrImageUrl(tableEntryUrl)}
                    alt={`Mã QR thực đơn ${selectedTable.name}`}
                  />
                  <a className="table-qr-link" href={tableEntryUrl} target="_blank" rel="noreferrer">
                    {tableEntryUrl}
                  </a>
                  <div className="modal-actions">
                    <button type="button" className="button-secondary" onClick={this.closeModal}>Đóng</button>
                    <button type="button" className="button-primary" onClick={this.printTableQr}>In mã QR</button>
                  </div>
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    );
  }
}

export default ReceptionComponent;
