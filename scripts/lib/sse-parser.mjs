/**
 * Разбор Server-Sent Events для нагрузочного клиента. Node не приносит
 * EventSource, а тянуть зависимость ради замера нельзя; формат здесь ровно
 * тот, который пишет сервер: `event:`/`data:`/`retry:` и пустая строка между
 * блоками, с допуском CRLF и разрезом блока между чанками.
 */
export function createSseParser(onEvent) {
  let buffer = '';

  return (chunk) => {
    buffer += String(chunk).replace(/\r\n/g, '\n');
    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      dispatch(block, onEvent);
      boundary = buffer.indexOf('\n\n');
    }
  };
}

function dispatch(block, onEvent) {
  let event = 'message';
  const data = [];
  for (const line of block.split('\n')) {
    if (line === '' || line.startsWith(':')) continue;
    const separator = line.indexOf(':');
    const field = separator === -1 ? line : line.slice(0, separator);
    let value = separator === -1 ? '' : line.slice(separator + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') event = value || 'message';
    else if (field === 'data') data.push(value);
  }
  if (event === 'message' && data.length === 0) return;
  onEvent(event, data.join('\n'));
}
