import React, { useRef } from 'react';
import { formatDateInput, parseDateInput } from '../utils/vietnamDate';
import '../css/DateInput.css';

export default function DateInput({ value, onChange, min, ...inputProps }) {
  const calendar = useRef(null);
  const hasPicker = typeof HTMLInputElement !== 'undefined' && typeof HTMLInputElement.prototype.showPicker === 'function';

  return (
    <div className={hasPicker ? 'date-input date-input-with-picker' : 'date-input'}>
      <input
        {...inputProps}
        type="text"
        placeholder="dd/mm/yyyy"
        maxLength={10}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {hasPicker && (
        <>
          <input
            className="date-input-calendar"
            ref={calendar}
            type="date"
            tabIndex={-1}
            aria-hidden="true"
            value={parseDateInput(value) || ''}
            min={min}
            onChange={(event) => onChange(formatDateInput(event.target.value))}
          />
          <button
            className="date-input-picker"
            type="button"
            aria-label="Mở lịch"
            onClick={() => calendar.current.showPicker()}
          >
            <span className="date-input-picker-icon" aria-hidden="true" />
          </button>
        </>
      )}
    </div>
  );
}
