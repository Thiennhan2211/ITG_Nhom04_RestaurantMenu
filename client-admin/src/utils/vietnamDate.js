const vietnamDateFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
});

export const getVietnamDateString = (date = new Date()) => {
  if (Number.isNaN(date.getTime())) return '';
  const parts = vietnamDateFormatter.formatToParts(date);
  const year = parts.find(part => part.type === 'year').value;
  const month = parts.find(part => part.type === 'month').value;
  const day = parts.find(part => part.type === 'day').value;
  return `${year.padStart(4, '0')}-${month}-${day}`;
};

const isValidDateString = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
};

export const formatDateInput = (value) => isValidDateString(value) ? value.split('-').reverse().join('/') : '';

export const parseDateInput = (value) => {
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(value)) return '';
  const date = value.split('/').reverse().join('-');
  return isValidDateString(date) ? date : '';
};
