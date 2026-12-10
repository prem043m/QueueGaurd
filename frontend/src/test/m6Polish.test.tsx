import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AnimatedNumber } from '@/components/common/AnimatedNumber';
import { DataTable, type DataTableColumn } from '@/components/tables/DataTable';
import { DraggableDashboardGrid } from '@/components/tables/DraggableDashboardGrid';

interface SampleRow {
  id: number;
  name: string;
}

const COLUMNS: DataTableColumn<SampleRow>[] = [
  {
    key: 'id',
    header: 'ID',
    sortValue: (r) => r.id,
    render: (r) => <span>{r.id}</span>,
  },
  {
    key: 'name',
    header: 'Name',
    sortValue: (r) => r.name,
    render: (r) => <span>{r.name}</span>,
  },
];

describe('M6 DataTable', () => {
  it('filters and sorts rows with accessible aria-sort headers', () => {
    const rows: SampleRow[] = [
      { id: 2, name: 'Beta' },
      { id: 1, name: 'Alpha' },
    ];

    render(
      <DataTable
        data={rows}
        columns={COLUMNS}
        getRowKey={(r) => r.id}
        searchPlaceholder="Search rows"
        searchFilter={(r, q) => r.name.toLowerCase().includes(q)}
      />,
    );

    const nameHeader = screen.getByRole('button', { name: 'Name' });
    fireEvent.click(nameHeader);
    expect(nameHeader.closest('th')).toHaveAttribute('aria-sort', 'ascending');

    fireEvent.change(screen.getByPlaceholderText('Search rows'), {
      target: { value: 'alpha' },
    });
    expect(screen.getByText('Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Beta')).not.toBeInTheDocument();
  });
});

describe('M6 DraggableDashboardGrid', () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it('persists keyboard reorder and card resize per user in localStorage', () => {
    render(
      <DraggableDashboardGrid
        userId={42}
        scope="test-dash"
        widgets={[
          { id: 'w1', title: 'Widget One', render: () => <div>Body 1</div> },
          { id: 'w2', title: 'Widget Two', render: () => <div>Body 2</div> },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Move Widget One later' }));
    fireEvent.click(screen.getByRole('button', { name: 'Expand Widget One card' }));

    const saved = JSON.parse(
      window.localStorage.getItem('queueguard.dashboard.layout.42.test-dash')!,
    ) as { order: string[]; wideIds: string[] };
    expect(saved.order).toEqual(['w2', 'w1']);
    expect(saved.wideIds).toEqual(['w1']);
  });
});

describe('M6 AnimatedNumber', () => {
  it('renders numeric target cleanly', () => {
    render(<AnimatedNumber value={42} />);
    expect(screen.getByText('42')).toBeInTheDocument();
  });
});
