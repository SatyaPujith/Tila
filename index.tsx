import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { installAppGuard } from './services/appGuard';
import './index.css';

// Right-click and dev-tools blocking start before anything renders.
installAppGuard();

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);