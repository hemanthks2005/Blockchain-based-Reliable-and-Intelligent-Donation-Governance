import React, { useEffect, useState } from 'react';

const PAGE_SIZE = 5;

export function PaginatedTable({ children, resetKey, ...tableProps }) {
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [resetKey]);

  const sections = React.Children.toArray(children);
  const body = sections.find((child) => child.type === 'tbody');
  const rows = React.Children.toArray(body?.props.children);
  // Keep existing full-width empty-state messages without counting them as records.
  const isEmpty = rows.length === 0 || (rows.length === 1
    && React.Children.toArray(rows[0].props.children).some((cell) => cell.props?.colSpan));
  const total = isEmpty ? 0 : rows.length;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * PAGE_SIZE;

  useEffect(() => setPage((previous) => Math.min(previous, pageCount)), [pageCount]);

  return (
    <>
      <table {...tableProps}>
        {sections.map((section) => section === body
          ? React.cloneElement(section, {}, isEmpty ? rows : rows.slice(start, start + PAGE_SIZE))
          : section)}
      </table>
      <nav aria-label="Table pagination" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px', padding: '12px 20px', borderTop: '1px solid var(--border-light)', fontSize: '0.84rem' }}>
        <span aria-live="polite" style={{ color: 'var(--text-muted)' }}>
          {total ? `Showing ${start + 1}–${Math.min(start + PAGE_SIZE, total)} of ${total}` : 'No records'}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button type="button" className="btn-secondary" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)} style={{ padding: '7px 12px' }}>Previous</button>
          <span>Page {currentPage} of {pageCount}</span>
          <button type="button" className="btn-secondary" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)} style={{ padding: '7px 12px' }}>Next</button>
        </div>
      </nav>
    </>
  );
}
