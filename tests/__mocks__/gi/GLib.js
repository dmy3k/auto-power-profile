module.exports = {
  PRIORITY_DEFAULT: 0,
  SOURCE_REMOVE: false,
  SOURCE_CONTINUE: true,
  Source: {
    remove: (sourceId) => {
      if (sourceId !== null && sourceId !== undefined) {
        clearTimeout(sourceId);
      }
    }
  },
  timeout_add_seconds: (prio, seconds, fn) => {
    return setTimeout(() => fn(), seconds * 1000);
  }
};
