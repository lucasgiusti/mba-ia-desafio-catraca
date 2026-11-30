// Sessão (cookie-session) -> res.locals.currentUser = { id, name, role } | null
export function loadCurrentUser(req, res, next) {
  const s = req.session;
  res.locals.currentUser = s && s.userId ? { id: s.userId, name: s.name, role: s.role } : null;
  next();
}

function requireRole(role, message) {
  return (req, res, next) => {
    const user = res.locals.currentUser;
    if (!user) return res.redirect(302, '/entrar');
    if (user.role !== role) {
      return res.status(403).render('errors/403', { title: 'Acesso negado', message });
    }
    next();
  };
}

// Montado por prefixo em app.use('/organizador', requireOrganizer): protege toda a área (R13).
export const requireOrganizer = requireRole('organizer', 'Acesso restrito a organizadores');

export const requireParticipant = requireRole('participant', 'Acesso restrito a participantes');
