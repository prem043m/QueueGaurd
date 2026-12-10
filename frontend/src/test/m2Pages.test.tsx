import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';

describe('ConfirmDialog', () => {
  it('renders title, description, and calls onConfirm when clicked', async () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <ConfirmDialog
        open={true}
        onOpenChange={onOpenChange}
        title="Confirm Queue CLOSE"
        description="Close Helpdesk queue?"
        confirmLabel="Confirm close"
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByText('Confirm Queue CLOSE')).toBeInTheDocument();
    expect(screen.getByText('Close Helpdesk queue?')).toBeInTheDocument();
    screen.getByRole('button', { name: 'Confirm close' }).click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
