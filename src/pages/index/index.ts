import { ensureVerified, login } from '../../services/auth';

Page({
  onLoad() {
    login().catch(() => {
      // Guest mode is acceptable on the home page.
    });
  },
  async onTapProtected() {
    const ok = await ensureVerified();
    if (!ok) return;
    // Proceed with the protected action.
  },
});
