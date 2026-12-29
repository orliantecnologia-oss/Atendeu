import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
// Fontes no próprio pacote: o painel abre sem depender de outro site.
import 'material-icons/iconfont/filled.css';
import 'material-icons/iconfont/outlined.css';
import '@fontsource/roboto/latin-400.css';
import '@fontsource/roboto/latin-500.css';
import '@fontsource/roboto/latin-700.css';
import '@fontsource/poppins/latin-400.css';
import '@fontsource/poppins/latin-500.css';
import '@fontsource/poppins/latin-600.css';
import '@fontsource/poppins/latin-700.css';
import '@fontsource/bebas-neue/latin-400.css';
import './index.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <App />
);
