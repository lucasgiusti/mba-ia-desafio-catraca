// Autenticação da API de parceiros por X-Api-Key (verificada antes de qualquer outra coisa).
import { timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

const expected = Buffer.from(config.partnerApiKey);

export function requirePartnerKey(req, res, next) {
  const given = Buffer.from(req.get('X-Api-Key') ?? '');
  if (given.length === expected.length && timingSafeEqual(given, expected)) return next();
  res.status(401).json({ error: 'unauthorized' });
}
