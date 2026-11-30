// Accès à localStorage tolérant aux données absentes ou abîmées.

export function loadValue(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}

export function saveValue(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn('Sauvegarde locale impossible :', error);
  }
}

export function removeValue(key) {
  try {
    localStorage.removeItem(key);
  } catch (error) {
    console.warn('Suppression locale impossible :', error);
  }
}
