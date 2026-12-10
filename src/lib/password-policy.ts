export function validatePasswordStrength(password: string): string | null {
  if (password.length < 12 || password.length > 128 || !/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password)) {
    return "Use 12–128 characters with uppercase, lowercase, a number, and a symbol.";
  }
  return null;
}
