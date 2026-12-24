// @vitest-environment jsdom
import { createElement } from 'react';

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AddButton } from '@/components/ui/add-button';
import { NoteButton } from '@/components/ui/note-button';

/**
 * ─── LANDMARK: SHEET ACTION BUTTON TESTS ──────────────────────────────────
 * Два стандарта листов: иконка заметки без фона (muted → primary при записи)
 * и кнопка «Добавить» (просмотр — outline, правка — primary). Геометрию и
 * итоговый цвет в браузере проверяют визуальные спеки; здесь — контракт
 * компонентов: состояния, доступные имена, классы тональности и проброс props.
 */

afterEach(() => {
  cleanup();
});

describe('NoteButton', () => {
  it('пустая заметка: ghost без фона, muted-иконка, состояние empty', () => {
    render(
      createElement(NoteButton, {
        label: 'Notes for Wisdom',
        hasNote: false,
        'data-testid': 'note-wisdom',
      } as React.ComponentProps<typeof NoteButton>),
    );

    const button = screen.getByRole('button', { name: 'Notes for Wisdom' });
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('data-testid', 'note-wisdom');
    expect(button).toHaveAttribute('data-note-button', '');
    expect(button).toHaveAttribute('data-note-state', 'empty');
    expect(button.className).toContain('text-muted-foreground');
    expect(button.className).toContain('hover:bg-transparent');
    expect(button.className).not.toContain('bg-secondary');
    expect(button.className).not.toContain('text-primary ');
    // row: 24×24 на десктопе, зона 40×40 на телефоне.
    expect(button.className).toContain('h-6');
    expect(button.className).toContain('w-6');
    expect(button.className).toContain('max-md:h-10');
    expect(button.className).toContain('max-md:w-10');
    expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('записанная заметка меняет цвет и состояние, но не фон', () => {
    render(
      createElement(NoteButton, {
        label: 'Notes for Wisdom',
        hasNote: true,
      } as React.ComponentProps<typeof NoteButton>),
    );

    const button = screen.getByRole('button', { name: 'Notes for Wisdom' });
    expect(button).toHaveAttribute('data-note-state', 'filled');
    expect(button.className).toContain('text-primary');
    expect(button.className).toContain('hover:bg-transparent');
    expect(button.className).not.toContain('bg-secondary');
    expect(button.className).not.toContain('bg-primary');
  });

  it('compact: видимый квадрат 16 px и зона 32 px; touch=false убирает зону', () => {
    const { rerender } = render(
      createElement(NoteButton, {
        label: 'WS - Notes',
        hasNote: false,
        size: 'compact',
      } as React.ComponentProps<typeof NoteButton>),
    );

    const button = screen.getByRole('button', { name: 'WS - Notes' });
    expect(button.className).toContain('h-4');
    expect(button.className).toContain('w-4');
    expect(button.className).toContain('max-md:before:h-8');
    expect(button.className).toContain('max-md:before:w-8');
    expect(button.className).not.toContain('max-md:h-10');

    rerender(
      createElement(NoteButton, {
        label: 'WS - Notes',
        hasNote: true,
        size: 'compact',
        touch: false,
      } as React.ComponentProps<typeof NoteButton>),
    );
    const withoutTouch = screen.getByRole('button', { name: 'WS - Notes' });
    expect(withoutTouch).toHaveAttribute('data-note-state', 'filled');
    expect(withoutTouch.className).not.toContain('max-md:before:h-8');
  });

  it('пробрасывает onClick, title и className', () => {
    const onClick = vi.fn();
    render(
      createElement(NoteButton, {
        label: 'Notes for Wisdom',
        hasNote: false,
        title: 'Notes',
        className: 'absolute top-1 right-1',
        onClick,
      } as React.ComponentProps<typeof NoteButton>),
    );

    const button = screen.getByRole('button', { name: 'Notes for Wisdom' });
    expect(button).toHaveAttribute('title', 'Notes');
    expect(button.className).toContain('absolute');
    expect(button.className).toContain('top-1');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('AddButton', () => {
  it('просмотр: outline без акцентной заливки, состояние view', () => {
    render(
      createElement(AddButton, {
        'data-testid': 'add-things',
      } as React.ComponentProps<typeof AddButton>),
    );

    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('type', 'button');
    expect(button).toHaveAttribute('data-testid', 'add-things');
    expect(button).toHaveAttribute('data-add-button', '');
    expect(button).toHaveAttribute('data-add-state', 'view');
    expect(button.className).toContain('border-input');
    expect(button.className).toContain('bg-background');
    expect(button.className).not.toContain('bg-primary');
  });

  it('правка: primary-заливка, состояние edit', () => {
    render(
      createElement(AddButton, {
        editing: true,
      } as React.ComponentProps<typeof AddButton>),
    );

    const button = screen.getByRole('button');
    expect(button).toHaveAttribute('data-add-state', 'edit');
    expect(button.className).toContain('bg-primary');
    expect(button.className).toContain('text-primary-foreground');
    expect(button.className).not.toContain('border-input');
  });

  it('сохраняет размер, onClick, disabled и явный type', () => {
    const onClick = vi.fn();
    render(
      createElement(AddButton, {
        editing: false,
        size: 'sm',
        disabled: true,
        type: 'submit',
        onClick,
      } as React.ComponentProps<typeof AddButton>),
    );

    const button = screen.getByRole('button') as HTMLButtonElement;
    expect(button.className).toContain('h-9');
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});
