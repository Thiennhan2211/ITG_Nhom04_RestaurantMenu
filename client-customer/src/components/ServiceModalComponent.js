import React, { Component } from 'react';
import AnimatedDialog from './AnimatedDialog';
import '../css/ServiceModalComponent.css';

class ServiceModalComponent extends Component {
  constructor(props) {
    super(props);
    this.state = {
      requestType: 'Yêu cầu thanh toán', // Mặc định chọn yêu cầu thanh toán
      customNote: '',
      isSubmitting: false
    };
  }

  handleSubmit = async (closeDialog) => {
    const { requestType, customNote } = this.state;
    const finalContent = requestType === 'Hỗ trợ khác' ? (customNote || 'Hỗ trợ khác') : requestType;

    this.setState({ isSubmitting: true });
    const sent = await this.props.onSubmitService(finalContent);
    if (sent) closeDialog();
    else this.setState({ isSubmitting: false });
  }

  render() {
    const { requestType, customNote, isSubmitting } = this.state;
    const { onClose } = this.props;

    return (
      <AnimatedDialog variant="service" titleId="service-modal-title" onClose={onClose}>
        {closeDialog => <>
          <div className="service-modal-header">
            <h3 id="service-modal-title">Gọi phục vụ</h3>
            <button type="button" className="btn-close-service" aria-label="Đóng" onClick={closeDialog}>✕</button>
          </div>

          <div className="service-options">
            <label className="service-option-item">
              <input 
                type="radio" 
                name="serviceType" 
                checked={requestType === 'Yêu cầu thanh toán'}
                onChange={() => this.setState({ requestType: 'Yêu cầu thanh toán' })}
              />
              <span>Yêu cầu thanh toán</span>
            </label>

            <label className="service-option-item">
              <input 
                type="radio" 
                name="serviceType" 
                checked={requestType === 'Hỗ trợ khác'}
                onChange={() => this.setState({ requestType: 'Hỗ trợ khác' })}
              />
              <span>Hỗ trợ khác</span>
            </label>
          </div>

          {/* Hiển thị ô nhập ghi chú nếu chọn Hỗ trợ khác hoặc muốn nhập thêm */}
          {requestType === 'Hỗ trợ khác' && (
            <textarea 
              className="service-note-input"
              placeholder="Bạn cần hỗ trợ gì ?"
              value={customNote}
              onChange={(e) => this.setState({ customNote: e.target.value })}
            />
          )}

          <button type="button" className="btn-submit-service" disabled={isSubmitting} onClick={() => this.handleSubmit(closeDialog)}>
            {isSubmitting ? 'Đang gửi…' : 'Gọi nhân viên'}
          </button>
        </>}
      </AnimatedDialog>
    );
  }
}

export default ServiceModalComponent;
