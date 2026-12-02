// Silence the application logger during tests.
for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
  jest.spyOn(console, level).mockImplementation(() => {});
}
