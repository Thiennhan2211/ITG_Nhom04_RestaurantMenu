import React from 'react';
import axios from 'axios';
import CustomerHomeComponent from './components/CustomerHomeComponent';
import './CustomerModernTheme.css';

axios.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers['x-access-token'] = token;
  }
  return config;
});

axios.interceptors.response.use(
  response => response,
  error => {
    if (error.response?.status === 401 && String(error.config?.url || '').startsWith('/api/')) {
      localStorage.removeItem('token');
      localStorage.removeItem('role');
      localStorage.removeItem('username');
      window.location.reload();
    }
    return Promise.reject(error);
  }
);

function App() {
  return <CustomerHomeComponent />;
}

export default App;
