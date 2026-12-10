import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';

import { ConfirmDialog, PinPad } from '../components/pickers';
import { Button, KV } from '../components/ui';

describe('UI components', () => {
  it('restore confirmation stays disabled until the word is typed', async () => {
    const onConfirm = jest.fn();
    await render(<ConfirmDialog visible title="Replace all data?" message="m" confirmLabel="Restore" typeToConfirm="RESTORE" destructive onConfirm={onConfirm} onCancel={() => {}} />);
    await fireEvent.press(screen.getByText('Restore'));
    expect(onConfirm).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Type RESTORE to confirm'), 'restore');
    await fireEvent.press(screen.getByText('Restore'));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('cancel needs a reason', async () => {
    const onConfirm = jest.fn();
    await render(<ConfirmDialog visible title="Cancel?" message="m" confirmLabel="Cancel document" withReason onConfirm={onConfirm} onCancel={() => {}} />);
    await fireEvent.press(screen.getByText('Cancel document'));
    expect(onConfirm).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Reason (kept in the audit trail)'), 'Wrong customer');
    await fireEvent.press(screen.getByText('Cancel document'));
    expect(onConfirm).toHaveBeenCalledWith('Wrong customer');
  });

  it('PIN pad submits when full', async () => {
    const onSubmit = jest.fn();
    function Harness() {
      const [v, setV] = useState('');
      return <PinPad length={4} value={v} onChange={setV} onSubmit={onSubmit} />;
    }
    await render(<Harness />);
    for (const d of ['1', '2', '3', '4']) await fireEvent.press(screen.getByLabelText(d));
    expect(onSubmit).toHaveBeenCalledWith('1234');
  });

  it('buttons expose accessibility state', async () => {
    await render(
      <>
        <Button title="Save" onPress={() => {}} disabled />
        <KV k="Total" v="₹280.00" strong />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByText('₹280.00')).toBeTruthy();
  });
});
