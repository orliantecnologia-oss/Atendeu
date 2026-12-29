import React from 'react';
import { apiPost } from '../../services/api';
import { Painel, type Estado, type Chamar } from '../../../espaco/client/src/Painel';

const chamar: Chamar = (op, args = {}) => apiPost<Estado>('/api/agente/painel', { op, args });

export const Muse: React.FC = () => <Painel chamar={chamar} />;
