import React from 'react';
import { X, ChevronLeft, ChevronRight, ArrowUpDown } from 'lucide-react';
import { PaginationMeta } from '../types';

export function Modal({
  open,
  onClose,
  title,
  maxWidth = 'max-w-2xl',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  maxWidth?: string;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto">
      <div
        className={`w-full ${maxWidth} rounded-2xl bg-white shadow-2xl border border-slate-200 max-h-[92vh] flex flex-col`}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100">
          <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function Pagination({
  pagination,
  onPageChange,
}: {
  pagination: PaginationMeta;
  onPageChange: (page: number) => void;
}) {
  if (pagination.total === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-slate-200 bg-slate-50/70 text-sm text-slate-600">
      <div>
        Showing{' '}
        <span className="font-medium text-slate-900">
          {(pagination.page - 1) * pagination.limit + 1}
        </span>{' '}
        to{' '}
        <span className="font-medium text-slate-900">
          {Math.min(pagination.page * pagination.limit, pagination.total)}
        </span>{' '}
        of <span className="font-medium text-slate-900">{pagination.total}</span> records
      </div>
      <div className="flex items-center gap-2">
        <button
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-4 h-4" /> Prev
        </button>
        <span className="text-xs font-medium px-2">
          Page {pagination.page} of {pagination.totalPages}
        </span>
        <button
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          Next <ChevronRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export function SortHeader({
  label,
  field,
  sortBy,
  sortOrder,
  onSort,
  align = 'left',
}: {
  label: string;
  field: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  onSort: (field: string) => void;
  align?: 'left' | 'right';
}) {
  const active = sortBy === field;
  return (
    <button
      type="button"
      onClick={() => onSort(field)}
      className={`inline-flex items-center gap-1 font-semibold text-xs uppercase tracking-wider hover:text-indigo-600 ${
        active ? 'text-indigo-600' : 'text-slate-600'
      } ${align === 'right' ? 'ml-auto' : ''}`}
    >
      {label}
      <ArrowUpDown className={`w-3.5 h-3.5 ${active ? 'opacity-100' : 'opacity-40'}`} />
      {active && <span className="text-[10px]">{sortOrder === 'asc' ? '↑' : '↓'}</span>}
    </button>
  );
}
