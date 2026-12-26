import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AskPanel } from '@krikbuzz/ui';
import { useAsk } from '../logic/hooks';

function AskHarness() {
  const vm = useAsk('demo');
  return (
    <AskPanel
      loading={vm.loading}
      result={vm.result}
      error={vm.error}
      onAsk={(q) => void vm.ask(q)}
    />
  );
}

describe('AskPanel + useAsk', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders grounded answer, refusal styling, and error with retry', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          answer: 'India is 45/1 in 5.0 overs.',
          refused: false,
          grounding: { tool: 'currentScore', args: {} },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          answer: 'I can only answer from this match data.',
          refused: true,
          grounding: null,
        }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ error: 'INTERNAL_SERVER_ERROR', message: 'Boom' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          answer: 'Run rate is 9.0.',
          refused: false,
          grounding: { tool: 'runRate', args: {} },
        }),
      });

    vi.stubGlobal('fetch', fetchMock);
    const user = userEvent.setup();
    render(<AskHarness />);

    const input = screen.getByPlaceholderText(/Ask about score/i);
    await user.type(input, 'Score?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));

    await waitFor(() => expect(screen.getByText('India is 45/1 in 5.0 overs.')).toBeInTheDocument());
    expect(screen.getByText(/Based on: currentScore/i)).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, 'Who will win?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('I can only answer from this match data.')
    );

    await user.clear(input);
    await user.type(input, 'Run rate?');
    await user.click(screen.getByRole('button', { name: 'Ask' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Boom'));

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.getByText('Run rate is 9.0.')).toBeInTheDocument());
  });
});
