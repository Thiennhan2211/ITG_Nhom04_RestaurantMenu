import React, { Component } from 'react';
import axios from 'axios';
import MyContext from '../contexts/MyContext';
import '../css/ReportComponent.css';

const dateKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const monthKey = (date) => dateKey(date).slice(0, 7);
const escapeXml = (value) => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[character]));
const excelColumn = (index) => {
  let label = '';
  let value = index + 1;
  while (value) {
    const remainder = (value - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    value = Math.floor((value - 1) / 26);
  }
  return label;
};

const createExcelWorkbook = (rows) => {
  const cellXml = (value, column, row) => {
    const address = `${excelColumn(column)}${row + 1}`;
    const isMoney = typeof value === 'number' && (row === 4 || row === 7 || row === 8 || (row >= 12 && column >= 1 && column <= 3));
    const style = row === 0 ? 1 : row === 3 || row === 11 ? 2 : isMoney ? 3 : 0;
    const styleAttribute = style ? ` s="${style}"` : '';
    if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${address}"${styleAttribute}><v>${value}</v></c>`;
    return `<c r="${address}"${styleAttribute} t="inlineStr"><is><t xml:space="preserve">${escapeXml(value)}</t></is></c>`;
  };
  const worksheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="38" customWidth="1"/><col min="2" max="4" width="22" customWidth="1"/><col min="5" max="6" width="14" customWidth="1"/></cols><sheetData>${rows.map((row, rowIndex) => `<row r="${rowIndex + 1}">${row.map((value, columnIndex) => cellXml(value, columnIndex, rowIndex)).join('')}</row>`).join('')}</sheetData></worksheet>`;
  const files = [
    ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Báo cáo" sheetId="1" r:id="rId1"/></sheets></workbook>'],
    ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ['xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0 &quot;₫&quot;"/></numFmts><fonts count="3"><font><name val="Aptos"/><sz val="11"/></font><font><name val="Aptos Display"/><b/><sz val="16"/><color rgb="FF48181C"/></font><font><name val="Aptos"/><b/><color rgb="FFFFFFFF"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF66232A"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'],
    ['xl/worksheets/sheet1.xml', worksheet]
  ];
  const encoder = new TextEncoder();
  const crc32 = (bytes) => {
    let crc = 0xffffffff;
    bytes.forEach(byte => {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    });
    return (crc ^ 0xffffffff) >>> 0;
  };
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  files.forEach(([path, content]) => {
    const name = encoder.encode(path);
    const data = encoder.encode(content);
    const checksum = crc32(data);
    const localHeader = new Uint8Array(30 + name.length);
    const localView = new DataView(localHeader.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, data.length, true);
    localView.setUint16(26, name.length, true);
    localHeader.set(name, 30);
    localParts.push(localHeader, data);

    const centralHeader = new Uint8Array(46 + name.length);
    const centralView = new DataView(centralHeader.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, data.length, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, localOffset, true);
    centralHeader.set(name, 46);
    centralParts.push(centralHeader);
    localOffset += localHeader.length + data.length;
  });
  const centralOffset = localOffset;
  const centralSize = centralParts.reduce((total, part) => total + part.length, 0);
  const endRecord = new Uint8Array(22);
  const endView = new DataView(endRecord.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(8, files.length, true);
  endView.setUint16(10, files.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, centralOffset, true);
  const parts = [...localParts, ...centralParts, endRecord];
  const zip = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let offset = 0;
  parts.forEach(part => { zip.set(part, offset); offset += part.length; });
  return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
};

class ReportComponent extends Component {
  static contextType = MyContext;

  constructor(props) {
    super(props);
    const today = dateKey(new Date());
    this.state = {
      periodType: 'day',
      fromDate: today,
      toDate: today,
      fromMonth: monthKey(new Date()),
      toMonth: monthKey(new Date()),
      stats: { revenue: 0, cost: 0, profit: 0, orders: 0, customers: 0, products: 0 },
      chartData: [],
      loadedPeriod: null,
      tableRequests: [],
      topProducts: [],
      showToast: false,
      toastMsg: '',
      error: '',
      isLoading: false
    };
  }

  componentDidMount() {
    this.apiGetReports();
  }

  apiGetReports = async () => {
    const { periodType } = this.state;
    const fromDate = periodType === 'month' ? this.state.fromMonth : this.state.fromDate;
    const toDate = periodType === 'month' ? this.state.toMonth : this.state.toDate;
    if (!fromDate || !toDate || fromDate > toDate) {
      this.setState({ error: periodType === 'month'
        ? 'Tháng bắt đầu phải nhỏ hơn hoặc bằng tháng kết thúc.'
        : 'Ngày bắt đầu phải nhỏ hơn hoặc bằng ngày kết thúc.' });
      return false;
    }
    const config = {
      headers: { 'x-access-token': this.context.token },
      params: { periodType, fromDate, toDate }
    };
    this.setState({ isLoading: true, error: '' });
    try {
      const res = await axios.get('/api/admin/reports', config);
      if (res.data) {
        if (res.data.reportVersion !== 6 || res.data.period?.periodType !== periodType ||
            res.data.period?.fromDate !== fromDate || res.data.period?.toDate !== toDate) {
          this.setState({
            stats: { revenue: 0, cost: 0, profit: 0, orders: 0, customers: 0, products: 0 },
            chartData: [],
            loadedPeriod: null,
            tableRequests: [],
            topProducts: [],
            error: 'API báo cáo đang chạy phiên bản cũ hoặc chưa nhận khoảng ngày. Hãy khởi động lại backend hoặc triển khai lại Render.'
          });
          return false;
        }
        const chartData = Array.isArray(res.data.chartData) ? res.data.chartData : [];
        const revenue = chartData.reduce((sum, item) => sum + Number(item.revenue || 0), 0);
        const cost = chartData.reduce((sum, item) => sum + Number(item.cost || 0), 0);
        this.setState({
          stats: {
            revenue,
            cost,
            profit: revenue - cost,
            orders: Number(res.data.orders || 0),
            customers: Number(res.data.customers || 0),
            products: Number(res.data.products || 0)
          },
          chartData,
          loadedPeriod: { periodType, fromDate, toDate },
          tableRequests: Array.isArray(res.data.tableRequests) ? res.data.tableRequests : [],
          topProducts: Array.isArray(res.data.topProducts) ? res.data.topProducts : []
        });
      }
      return true;
    } catch (error) {
      this.setState({
        stats: { revenue: 0, cost: 0, profit: 0, orders: 0, customers: 0, products: 0 },
        chartData: [],
        loadedPeriod: null,
        tableRequests: [],
        topProducts: [],
        error: error.response?.data?.message || 'Không thể tải báo cáo. Vui lòng thử lại.'
      });
      return false;
    } finally {
      this.setState({ isLoading: false });
    }
  };

  btnFilterClick = async (e) => {
    e.preventDefault();
    const success = await this.apiGetReports();
    if (success) {
      this.setState({ showToast: true, toastMsg: this.state.periodType === 'month'
        ? 'Đã cập nhật báo cáo theo tháng.'
        : 'Đã cập nhật báo cáo theo ngày.' });
      setTimeout(() => this.setState({ showToast: false }), 3000);
    }
  };

  exportExcel = () => {
    const { loadedPeriod, chartData, stats } = this.state;
    if (!loadedPeriod) return;
    const { periodType, fromDate, toDate } = loadedPeriod;
    const from = fromDate;
    const to = toDate;
    const periodLabel = from === to ? from : `${from} đến ${to}`;
    const rows = [
      ['NHÀ HÀNG VĂN LANG', 'BÁO CÁO DOANH THU'],
      ['Thời gian', periodLabel],
      [],
      ['Chỉ tiêu', 'Giá trị'],
      ['Doanh thu (VND)', Number(stats.revenue || 0)],
      ['Số đơn đã thanh toán', Number(stats.orders || 0)],
      ['Số khách', Number(stats.customers || 0)],
      ['Giá vốn (VND)', Number(stats.cost || 0)],
      ['Lợi nhuận (VND)', Number(stats.profit || 0)],
      ['Sản phẩm trong thực đơn', Number(stats.products || 0)],
      [],
      [periodType === 'month' ? 'Tháng' : 'Ngày', 'Doanh thu (VND)', 'Giá vốn (VND)', 'Lợi nhuận (VND)', 'Số đơn', 'Số khách'],
      ...chartData.map(item => [
        item._id,
        Number(item.revenue || 0),
        Number(item.cost || 0),
        Number(item.profit ?? (Number(item.revenue || 0) - Number(item.cost || 0))),
        Number(item.orders || 0),
        Number(item.customers || 0)
      ])
    ];
    const file = createExcelWorkbook(rows);
    const url = URL.createObjectURL(file);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `Bao-cao-Van-Lang-${periodType === 'month' ? 'thang' : 'ngay'}-${from}${from === to ? '' : `-${to}`}.xlsx`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  render() {
    const { periodType, fromDate, toDate, fromMonth, toMonth, stats, chartData, tableRequests, topProducts, showToast, toastMsg, error, isLoading, loadedPeriod } = this.state;
    const safeChartData = chartData.length ? chartData : [{ _id: 'Chưa có dữ liệu', revenue: 0, cost: 0 }];
    const chartWidth = Math.max(500, safeChartData.length * 76);
    const maxValue = Math.max(...safeChartData.flatMap((item) => [
      Math.abs(Number(item.revenue || 0)),
      Math.abs(Number(item.cost || 0)),
      Math.abs(Number(item.profit ?? (Number(item.revenue || 0) - Number(item.cost || 0))))
    ]), 1);
    const getPoint = (item, index, key) => {
      const x = 38 + (safeChartData.length === 1 ? (chartWidth - 76) / 2 : (index / (safeChartData.length - 1)) * (chartWidth - 76));
      const y = 90 - (Number(item[key] || 0) / maxValue) * 70;
      return `${x},${y}`;
    };
    const revenuePoints = safeChartData.map((item, index) => getPoint(item, index, 'revenue')).join(' ');
    const costPoints = safeChartData.map((item, index) => getPoint(item, index, 'cost')).join(' ');
    const profitPoints = safeChartData.map((item, index) => getPoint(item, index, 'profit')).join(' ');
    const formatMoney = (value) => `${Number(value || 0).toLocaleString('vi-VN')} đ`;

    return (
      <div className="report-container">
        <h3 className="report-title">Báo cáo kinh doanh</h3>

        <form className="filter-bar" onSubmit={this.btnFilterClick}>
          <label htmlFor="report-period-type"><b>Xem theo:</b></label>
          <select
            id="report-period-type"
            className="filter-input"
            value={periodType}
            onChange={(e) => this.setState({ periodType: e.target.value })}
          >
            <option value="day">Ngày</option>
            <option value="month">Tháng</option>
          </select>
          {periodType === 'month' && (
            <>
              <label htmlFor="report-from-month"><b>Từ tháng:</b></label>
              <input
                id="report-from-month"
                type="month"
                className="filter-input"
                value={fromMonth}
                max={toMonth || undefined}
                onChange={(e) => this.setState({ fromMonth: e.target.value })}
              />
              <label htmlFor="report-to-month"><b>Đến tháng:</b></label>
              <input
                id="report-to-month"
                type="month"
                className="filter-input"
                value={toMonth}
                min={fromMonth || undefined}
                onChange={(e) => this.setState({ toMonth: e.target.value })}
              />
            </>
          )}
          <span style={{ display: periodType === 'day' ? 'contents' : 'none' }}>
          <label htmlFor="report-from-date"><b>Từ ngày:</b></label>
          <input
            id="report-from-date"
            type="date"
            className="filter-input"
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => this.setState({ fromDate: e.target.value })}
          />
          <label htmlFor="report-to-date"><b>Đến ngày:</b></label>
          <input
            id="report-to-date"
            type="date"
            className="filter-input"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => this.setState({ toDate: e.target.value })}
          />
          </span>
          <button className="filter-btn" type="submit" disabled={isLoading}>
            {isLoading ? 'Đang lọc...' : 'Lọc dữ liệu'}
          </button>
          <button className="export-report-btn" type="button" onClick={this.exportExcel} disabled={isLoading || !loadedPeriod}>
            ↓ Xuất Excel
          </button>
        </form>
        {error && <div className="report-filter-error" role="alert">{error}</div>}

        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-title">Doanh thu</div>
            <div className="stat-value">{formatMoney(stats.revenue)}</div>
          </div>
          <div className="stat-card">
            <div className="stat-title">Giá vốn</div>
            <div className="stat-value">{formatMoney(stats.cost)}</div>
          </div>
          <div className="stat-card">
            <div className="stat-title">Lãi / lỗ sau giá vốn</div>
            <div className="stat-value">{formatMoney(stats.profit)}</div>
          </div>
          <div className="stat-card">
            <div className="stat-title">Số đơn đã thanh toán</div>
            <div className="stat-value">{stats.orders} đơn</div>
          </div>
          <div className="stat-card">
            <div className="stat-title">Số khách hàng</div>
            <div className="stat-value">{stats.customers} khách</div>
          </div>
          <div className="stat-card">
            <div className="stat-title">Sản phẩm trong thực đơn</div>
            <div className="stat-value">{stats.products} món</div>
          </div>
        </div>

        <div className="content-row">
          <div className="chart-box">
            <h4 style={{ marginBottom: '8px' }}>Doanh thu và giá vốn theo {periodType === 'month' ? 'tháng' : 'ngày'}</h4>
            <div className="report-chart-legend">
              <span><i className="legend-revenue" /> Doanh thu</span>
              <span><i className="legend-cost" /> Giá vốn</span>
              <span><i className="legend-profit" /> Lợi nhuận</span>
            </div>
            <div className="report-chart-scroll">
              <svg viewBox={`0 0 ${chartWidth} 190`} style={{ width: `${chartWidth}px`, height: '190px' }} role="img" aria-label="Biểu đồ doanh thu, giá vốn và lợi nhuận theo ngày">
                <line x1="0" y1="90" x2={chartWidth} y2="90" stroke="#f8ecee" strokeDasharray="4 5" />
                <polyline fill="none" stroke="#922536" strokeWidth="3" points={revenuePoints} />
                <polyline fill="none" stroke="var(--accent)" strokeWidth="3" points={costPoints} />
                <polyline fill="none" stroke="#5b5152" strokeWidth="3" points={profitPoints} />
                {safeChartData.map((item, index) => {
                  const x = 38 + (safeChartData.length === 1 ? (chartWidth - 76) / 2 : (index / (safeChartData.length - 1)) * (chartWidth - 76));
                  const revenueY = 90 - (Number(item.revenue || 0) / maxValue) * 70;
                  const costY = 90 - (Number(item.cost || 0) / maxValue) * 70;
                  const profitY = 90 - (Number(item.profit ?? (Number(item.revenue || 0) - Number(item.cost || 0))) / maxValue) * 70;
                  return (
                    <g key={item._id || index}>
                      <circle cx={x} cy={revenueY} r="4" fill="#922536" />
                      <circle cx={x} cy={costY} r="4" fill="var(--accent)" />
                      <circle cx={x} cy={profitY} r="4" fill="#5b5152" />
                      <text x={x} y="183" fontSize="11" textAnchor="middle" fill="#666">{item._id}</text>
                    </g>
                  );
                })}
              </svg>
            </div>
          </div>

          <div className="notification-box">
            <h4 style={{ marginBottom: '15px', color: '#681823' }}>Đơn đang chờ bếp nhận</h4>
            <div style={{ fontSize: '13px', lineHeight: '1.6' }}>
              {!tableRequests.length ? (
                <div style={{ color: '#888', fontStyle: 'italic' }}>Không có đơn đang chờ bếp trong khoảng thời gian đã chọn.</div>
              ) : (
                tableRequests.map((req) => (
                  <div key={req._id} className="pending-report-order">
                    <div><b>Bàn: {req.tableNo || 'N/A'}</b> - {req.customerName || 'Khách'}</div>
                    <div className="pending-report-total">{formatMoney(req.total)}</div>
                    <div className="pending-report-date">{new Date(req.cdate).toLocaleDateString('vi-VN')}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        <div className="top-products-box">
          <h4 style={{ marginBottom: '15px' }}>Sản phẩm bán chạy trong {periodType === 'month' ? 'các tháng' : 'khoảng ngày'} đã chọn</h4>
          <div className="top-products-grid">
            {!topProducts.length ? (
              <div style={{ color: '#888', fontStyle: 'italic' }}>Chưa có dữ liệu sản phẩm bán chạy.</div>
            ) : (
              topProducts.map((item, index) => (
                <div key={item._id || index} className="product-item">
                  {item.image ? <img src={item.image} alt={item.name} className="product-img" /> : <div className="product-placeholder">#{index + 1}</div>}
                  <div>
                    <div style={{ fontWeight: 'bold', fontSize: '14px' }}>{item.name}</div>
                    <div style={{ color: '#A82B3A', fontSize: '13px', fontWeight: 'bold' }}>
                      {Number(item.totalSold || 0)} đã bán · {formatMoney(item.price)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {showToast && <div className="toast-popup"><span className="toast-icon">✓</span><span>{toastMsg}</span></div>}
      </div>
    );
  }
}

export default ReportComponent;
