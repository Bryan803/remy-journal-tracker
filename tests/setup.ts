import '@testing-library/jest-dom'

// jsdom does not implement window.scrollTo and logs an error on every call; the shared scroll lock
// calls it on release. Tests that care about it stub it themselves.
window.scrollTo = () => {}
