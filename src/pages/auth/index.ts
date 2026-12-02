import { refreshAuthState } from '../../services/auth';

Page({
  data: { redirect: '' },
  onLoad(query: { redirect?: string }) {
    if (query && query.redirect) {
      this.setData({ redirect: decodeURIComponent(query.redirect) });
    }
  },
  async afterVerifyPassed() {
    await refreshAuthState();
    // Navigate back to the pending redirect target after verification.
  },
});
