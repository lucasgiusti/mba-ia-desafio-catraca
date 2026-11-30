// Única leitura de process.env do projeto. Os defaults são os mesmos do compose.yaml.
const env = process.env;

export const config = {
  port: Number(env.PORT || 4100),
  databaseUrl: env.DATABASE_URL || 'postgres://catraca:catraca@localhost:5432/catraca',
  sessionSecret: env.SESSION_SECRET || 'catraca-dev-secret',
  partnerApiKey: env.PARTNER_API_KEY || 'catraca-parceiro-2026',
  gatewayDelayScale: Number(env.GATEWAY_DELAY_SCALE ?? 1),
};
