export interface Session {
    id: string;
    name: string;
    config?: SessionConfig;
    connection?: any;
}

export interface SessionConfig {
    apiKey: string;
    systemPrompt: string;
    objective?: string;
    restrictions?: string;
    tone?: string;
    signature?: string;
    greeting?: string;
    active?: boolean;
    crmActive?: boolean;
    catalogEnabled?: boolean;
    adminPhone?: string;
    adminAlertActive?: boolean;
    provider?: string;
    model?: string;
}
