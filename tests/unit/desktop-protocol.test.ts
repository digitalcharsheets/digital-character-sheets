import { describe, expect, it } from 'vitest';

import {
  createLineSplitter,
  formatError,
  formatEvent,
  formatMessage,
  formatSuccess,
  parseCommandLine,
  PROTOCOL_VERSION,
  ProtocolError,
} from '../../scripts/desktop-protocol.mjs';

/**
 * ─── LANDMARK: DESKTOP PROTOCOL ────────────────────────────────────────────
 * Единый контракт NDJSON между треем и агентом: плоские команды, id в ответе,
 * protocol=1, ошибки с code/message. C++-парсер повторяет те же правила,
 * поэтому разбор должен быть строгим, но не падать на неизвестных полях.
 */

describe('desktop-protocol: разбор команд', () => {
  it('разбирает плоскую команду с id, protocol и полями', () => {
    expect(
      parseCommandLine('{"id":7,"cmd":"setPort","port":3000,"protocol":1}'),
    ).toEqual({ id: 7, cmd: 'setPort', port: 3000, protocol: 1 });
    expect(parseCommandLine('{"id":"abc","cmd":"status"}')).toEqual({
      id: 'abc',
      cmd: 'status',
    });
    expect(parseCommandLine('  {"id":1,"cmd":"start"}  ')).toBeTruthy();
  });

  it('пустая строка пропускается', () => {
    expect(parseCommandLine('')).toBeNull();
    expect(parseCommandLine('   ')).toBeNull();
  });

  it('битый JSON, массив и скаляр — bad_json', () => {
    for (const line of ['{', '[]', 'null', '"x"', '42']) {
      expect(() => parseCommandLine(line), line).toThrowError(ProtocolError);
      try {
        parseCommandLine(line);
      } catch (error) {
        expect((error as ProtocolError).code).toBe('bad_json');
        expect((error as ProtocolError).id).toBeNull();
      }
    }
  });

  it('нет id, нет cmd, вложенные поля — bad_request', () => {
    for (const line of [
      '{"cmd":"status"}',
      '{"id":null,"cmd":"status"}',
      '{"id":{},"cmd":"status"}',
      '{"id":1}',
      '{"id":1,"cmd":"  "}',
      '{"id":1,"cmd":"moveData","path":{"a":1}}',
      '{"id":1,"cmd":"moveData","path":[1,2]}',
    ]) {
      expect(() => parseCommandLine(line), line).toThrowError(ProtocolError);
      try {
        parseCommandLine(line);
      } catch (error) {
        expect((error as ProtocolError).code).toBe('bad_request');
      }
    }
  });

  it('protocol не равен 1 — protocol_unsupported с id', () => {
    try {
      parseCommandLine('{"id":5,"cmd":"status","protocol":2}');
      throw new Error('ожидалась ошибка');
    } catch (error) {
      expect(error).toBeInstanceOf(ProtocolError);
      expect((error as ProtocolError).code).toBe('protocol_unsupported');
      expect((error as ProtocolError).id).toBe(5);
    }
  });

  it('скалярные поля null/boolean/number допустимы', () => {
    expect(
      parseCommandLine('{"id":1,"cmd":"logTail","lines":60,"raw":null}'),
    ).toEqual({ id: 1, cmd: 'logTail', lines: 60, raw: null });
  });
});

describe('desktop-protocol: сборка сообщений', () => {
  it('все сообщения несут protocol=1 и завершаются переводом строки', () => {
    for (const line of [
      formatMessage({ a: 1 }),
      formatEvent('state', { state: 'stopped' }),
      formatSuccess(3, { state: 'running' }),
      formatError(4, 'port_busy', 'занят'),
    ]) {
      expect(line.endsWith('\n')).toBe(true);
      const parsed = JSON.parse(line);
      expect(parsed.protocol).toBe(PROTOCOL_VERSION);
    }
  });

  it('событие без id, ответ с id, ошибка с code/message', () => {
    expect(JSON.parse(formatEvent('hello', { version: '0.60.0' }))).toEqual({
      protocol: 1,
      event: 'hello',
      version: '0.60.0',
    });
    expect(JSON.parse(formatSuccess(2, { port: 3000 }))).toEqual({
      protocol: 1,
      id: 2,
      ok: true,
      port: 3000,
    });
    expect(JSON.parse(formatError('x', 'port_busy', 'занят'))).toEqual({
      protocol: 1,
      id: 'x',
      ok: false,
      error: { code: 'port_busy', message: 'занят' },
    });
  });

  it('кириллица и пути с пробелами сериализуются как UTF-8 JSON', () => {
    const line = formatEvent('state', {
      effectiveDataDir:
        'C:\\Users\\Иван\\AppData\\Local\\Digital Charsheets\\data',
    });
    expect(JSON.parse(line)).toMatchObject({
      effectiveDataDir:
        'C:\\Users\\Иван\\AppData\\Local\\Digital Charsheets\\data',
    });
  });
});

describe('desktop-protocol: построчный разбор потока', () => {
  it('склеивает неполные строки, отбрасывает CR и пустые строки', () => {
    const lines: string[] = [];
    const splitter = createLineSplitter((line) => lines.push(line));
    splitter.push('{"id":1,"cmd":"st');
    splitter.push('atus"}\n\n{"id":2,"cmd":"start"}\r\n');
    splitter.push('{"id":3,"cmd":"stop"}');
    expect(lines).toEqual([
      '{"id":1,"cmd":"status"}',
      '{"id":2,"cmd":"start"}',
    ]);
    splitter.flush();
    expect(lines).toEqual([
      '{"id":1,"cmd":"status"}',
      '{"id":2,"cmd":"start"}',
      '{"id":3,"cmd":"stop"}',
    ]);
  });
});
