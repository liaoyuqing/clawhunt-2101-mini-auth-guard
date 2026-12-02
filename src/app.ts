import { login, stopRetryTimers } from './services/auth';

App({
  onLaunch() {
    login().catch(() => {
      // Stay in guest mode; public content remains browsable.
    });
  },
  onHide() {
    stopRetryTimers();
  },
});
