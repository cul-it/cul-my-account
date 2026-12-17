
document.addEventListener('DOMContentLoaded', () => {
  /**
   * Handle clicks and Enter/Space presses on sortable headers, including
   * headers added after page load. Update the sort direction and announcement.
   * Headers with data-nonsort and other key presses are ignored.
   * @param {MouseEvent|KeyboardEvent} event
   */
  const handleSort = (event) => {
    if (typeof event.target.closest !== 'function') {
      return;
    }
    const header = event.target.closest('table.tablesort th');
    if (!header || header.hasAttribute('data-nonsort')) {
      return;
    }

    if (event.type === 'keydown' && !(event.key === 'Enter' || event.key === ' ')) {
      return;
    }
    // Stop the scrolling for the Space key
    if (event.key === ' ') {
      event.preventDefault();
    }

    // Determine the sort direction and set styles
    const table = header.closest('table');
    const columnIndex = header.cellIndex;
    const isAscending = header.classList.contains('ascending');
    header.classList.toggle('ascending', !isAscending);
    header.classList.toggle('descending', isAscending);

    // Update aria-sort for active header and reset others
    const newSort = isAscending ? 'descending' : 'ascending';
    header.setAttribute('aria-sort', newSort);
    Array.from(header.parentNode.children)
      .filter((th) => th !== header)
      .forEach((th) => {
        th.setAttribute('aria-sort', 'none');
        th.classList.remove('ascending', 'descending');
      });

    document.querySelector('#sort-announcement').textContent = `${header.textContent.trim()} sorted in ${newSort} order`;
    sortTable(table, columnIndex, !isAscending);
  };

  document.addEventListener('click', handleSort);
  document.addEventListener('keydown', handleSort);

  /**
   * Sort and reorder a table's body rows by a column. Explicit sort values and
   * timestamps take precedence over numeric values and text. Missing explicit
   * values sort last in either direction.
   * @param {HTMLTableElement} table
   * @param {number} columnIndex - Index of the column to sort.
   * @param {boolean} ascending - Whether to sort in ascending order.
   */
  const sortTable = (table, columnIndex, ascending) => {
    const tbody = table.querySelector('tbody');
    const rows = Array.from(tbody.querySelectorAll('tr'));

    // Sort rows based on the content of the clicked column
    rows.sort((a, b) => {
      const cellA = a.children[columnIndex].textContent.trim();
      const cellB = b.children[columnIndex].textContent.trim();
      const aSortValue = a.children[columnIndex].getAttribute('data-sort-value');
      const bSortValue = b.children[columnIndex].getAttribute('data-sort-value');
      const aTimestamp = a.children[columnIndex].getAttribute('data-timestamp');
      const bTimestamp = b.children[columnIndex].getAttribute('data-timestamp');

      if (aSortValue || bSortValue) {
        if (!aSortValue) return 1;
        if (!bSortValue) return -1;
        if (!isNaN(aSortValue) && !isNaN(bSortValue)) {
          return ascending ? aSortValue - bSortValue : bSortValue - aSortValue;
        }
        return ascending ? aSortValue.localeCompare(bSortValue) : bSortValue.localeCompare(aSortValue);
      }

      if (aTimestamp || bTimestamp) {
        if (!aTimestamp) return 1;
        if (!bTimestamp) return -1;
        return ascending ? aTimestamp.localeCompare(bTimestamp) : bTimestamp.localeCompare(aTimestamp);
      }
      else if (!isNaN(cellA) && !isNaN(cellB)) {
        return ascending ? cellA - cellB : cellB - cellA;
      }

      // Fall back to string comparison if no timestamps or numeric values are found
      return ascending
        ? cellA.localeCompare(cellB, undefined, { numeric: true }) 
        : cellB.localeCompare(cellA, undefined, { numeric: true });
    });

    // Append rows back to the table
    rows.forEach((row) => tbody.appendChild(row));
  };

  const initializeTables = (container) => {
    container.querySelectorAll('table.tablesort th[data-default-sort]').forEach((header) => {
      sortTable(header.closest('table'), header.cellIndex, true);
      header.classList.add('ascending');
      header.setAttribute('aria-sort', 'ascending');
    });
  };

  document.addEventListener('myaccount:table-loaded', (event) => initializeTables(event.target));
  initializeTables(document);
});