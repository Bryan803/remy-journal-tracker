import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import SettingsPage from '@/app/settings/page';

describe('SettingsPage', () => {
  it('links to Data Management', () => {
    render(<SettingsPage />);

    expect(screen.getByRole('link', { name: /data management/i })).toHaveAttribute(
      'href',
      '/settings/data'
    );
  });
});
