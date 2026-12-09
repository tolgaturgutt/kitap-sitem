// Android geri tuşu için basit bir yığın: açık panel/menüler kendini buraya
// kaydeder, geri tuşu önce en son açılanı kapatır, sayfadan çıkmaz.
const handlers = [];

export function pushBackHandler(handler) {
  handlers.push(handler);
  return () => {
    const index = handlers.lastIndexOf(handler);
    if (index !== -1) handlers.splice(index, 1);
  };
}

export function runBackHandler() {
  const handler = handlers[handlers.length - 1];
  if (!handler) return false;
  handler();
  return true;
}
