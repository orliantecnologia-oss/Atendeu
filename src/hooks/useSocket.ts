import { useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { getSocketUrl, getToken } from '../services/api';

let sharedSocket: Socket | null = null;
let refCount = 0;

const getSharedSocket = (): Socket => {
    if (!sharedSocket) {
        sharedSocket = io(getSocketUrl(), {
            auth: (cb) => cb({ token: getToken() }),
            transports: ['websocket', 'polling'],
            reconnection: true,
            reconnectionDelay: 1000
        });
    }
    refCount++;
    return sharedSocket;
};

const releaseSharedSocket = (): void => {
    refCount--;
    if (refCount <= 0 && sharedSocket) {
        sharedSocket.disconnect();
        sharedSocket = null;
        refCount = 0;
    }
};

type EventHandler = (...args: any[]) => void;

interface UseSocketOptions {
    events?: Record<string, EventHandler>;
    enabled?: boolean;
}

export const useSocket = (options: UseSocketOptions = {}) => {
    const { events = {}, enabled = true } = options;
    const socketRef = useRef<Socket | null>(null);
    const eventsRef = useRef(events);
    eventsRef.current = events;

    useEffect(() => {
        if (!enabled) return;

        const socket = getSharedSocket();
        socketRef.current = socket;

        // Register event listeners
        // Consulta eventsRef a cada evento; registrar o handler direto prenderia o estado da primeira renderização.
        const entries = Object.keys(eventsRef.current).map(
            (event): [string, EventHandler] => [event, (...args) => eventsRef.current[event]?.(...args)]
        );
        entries.forEach(([event, handler]) => {
            socket.on(event, handler);
        });

        return () => {
            entries.forEach(([event, handler]) => {
                socket.off(event, handler);
            });
            socketRef.current = null;
            releaseSharedSocket();
        };
    }, [enabled]);

    const emit = useCallback((event: string, ...args: any[]) => {
        socketRef.current?.emit(event, ...args);
    }, []);

    return { socket: socketRef.current, emit };
};
