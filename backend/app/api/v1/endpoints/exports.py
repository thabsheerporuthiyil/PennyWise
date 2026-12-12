"""Downloadable, user-scoped transaction reports."""

import csv
import io
import unicodedata
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response

from app.api.dependencies import get_finance_service
from app.services.finance import FinanceService

router = APIRouter(prefix="/exports", tags=["exports"])


async def _load_transactions(
    service: FinanceService,
    *,
    account_id: UUID | None,
    category_id: UUID | None,
    transaction_type: str | None,
    start_date: date | None,
    end_date: date | None,
):
    rows = []
    offset = 0
    while True:
        batch, total = await service.list_transactions(
            account_id=account_id,
            category_id=category_id,
            transaction_type=transaction_type,
            start_date=start_date,
            end_date=end_date,
            limit=100,
            offset=offset,
        )
        rows.extend(batch)
        offset += len(batch)
        if not batch or offset >= total:
            return rows


async def _load_names(service: FinanceService) -> tuple[dict[UUID, str], dict[UUID, str]]:
    accounts: dict[UUID, str] = {}
    categories: dict[UUID, str] = {}
    offset = 0
    while True:
        batch, total = await service.list_accounts(include_archived=True, limit=100, offset=offset)
        accounts.update({account.id: account.name for account, _ in batch})
        offset += len(batch)
        if not batch or offset >= total:
            break
    offset = 0
    while True:
        batch, total = await service.list_categories(
            include_archived=True, category_type=None, limit=100, offset=offset
        )
        categories.update({category.id: category.name for category in batch})
        offset += len(batch)
        if not batch or offset >= total:
            break
    return accounts, categories


def _filtered_transactions(
    service: FinanceService,
    account_id: UUID | None,
    category_id: UUID | None,
    transaction_type: str | None,
    start_date: date | None,
    end_date: date | None,
):
    return _load_transactions(
        service,
        account_id=account_id,
        category_id=category_id,
        transaction_type=transaction_type,
        start_date=start_date,
        end_date=end_date,
    )


def _safe_csv_cell(value: str) -> str:
    # Prevent spreadsheet applications from interpreting user-entered text as formulas.
    if value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value


def _transaction_values(transaction, accounts: dict[UUID, str], categories: dict[UUID, str]):
    source = accounts.get(transaction.account_id, "Account")
    destination = accounts.get(transaction.to_account_id, "") if transaction.to_account_id else ""
    account = f"{source} -> {destination}" if destination else source
    return (
        transaction.transaction_date.isoformat(),
        transaction.transaction_type.title(),
        transaction.description or "",
        categories.get(transaction.category_id, "") if transaction.category_id else "",
        account,
        format(transaction.amount, ".2f"),
        transaction.currency,
    )


def _csv_bytes(transactions, accounts: dict[UUID, str], categories: dict[UUID, str]) -> bytes:
    buffer = io.StringIO(newline="")
    writer = csv.writer(buffer)
    writer.writerow(("Date", "Type", "Description", "Category", "Account", "Amount", "Currency"))
    for transaction in transactions:
        values = _transaction_values(transaction, accounts, categories)
        writer.writerow(
            [values[0], values[1], *(_safe_csv_cell(value) for value in values[2:5]), *values[5:]]
        )
    return ("\ufeff" + buffer.getvalue()).encode("utf-8")


def _pdf_bytes(transactions, accounts: dict[UUID, str], categories: dict[UUID, str]) -> bytes:
    page_width, page_height = 842, 595  # A4 landscape, points
    margin = 42
    content_width = page_width - margin * 2
    generated = datetime.now(UTC).strftime("%d %b %Y, %H:%M UTC")
    totals: dict[tuple[str, str], Decimal] = {}
    for transaction in transactions:
        key = (transaction.currency, transaction.transaction_type)
        totals[key] = totals.get(key, Decimal("0.00")) + transaction.amount
    summary = (
        "  |  ".join(
            f"{kind.title()} {currency} {amount:,.2f}"
            for (currency, kind), amount in sorted(totals.items())
        )
        or "No totals for this selection"
    )
    records = []
    for transaction in transactions:
        values = _transaction_values(transaction, accounts, categories)
        records.append(
            (
                values[0],
                values[1],
                values[2] or "—",
                values[3] or "—",
                values[4],
                f"{values[6]} {Decimal(values[5]):,.2f}",
            )
        )
    if not records:
        records = [("", "", "No transactions match the selected filters.", "", "", "")]

    column_widths = [67, 68, 176, 102, 218, 127]
    row_height = 25
    first_page_capacity = 14
    later_page_capacity = 14
    pages: list[list[tuple[str, ...]]] = []
    pages.append(records[:first_page_capacity])
    remaining = records[first_page_capacity:]
    while remaining:
        pages.append(remaining[:later_page_capacity])
        remaining = remaining[later_page_capacity:]

    def ascii_text(value: str) -> str:
        normalized = unicodedata.normalize("NFKD", value)
        return normalized.encode("ascii", "replace").decode("ascii")

    def pdf_string(value: str) -> str:
        safe = ascii_text(value).replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
        return f"({safe})"

    def draw_text(
        parts: list[str],
        x: float,
        y: float,
        value: str,
        *,
        size: int = 8,
        color: str = "0.07 0.07 0.08",
        bold: bool = False,
        max_width: float | None = None,
    ):
        text = ascii_text(value)
        if max_width is not None:
            max_chars = max(1, int(max_width / (size * 0.53)))
            if len(text) > max_chars:
                text = text[: max(1, max_chars - 3)] + "..."
        font = "F2" if bold else "F1"
        parts.append(
            f"{color} rg BT /{font} {size} Tf 1 0 0 1 {x:.2f} {y:.2f} Tm {pdf_string(text)} Tj ET"
        )

    page_streams: list[bytes] = []
    headers = ("DATE", "TYPE", "DESCRIPTION", "CATEGORY", "ACCOUNT", "AMOUNT")
    for page_number, page_rows in enumerate(pages, start=1):
        parts: list[str] = []
        draw_text(parts, margin, page_height - 43, "PennyWise", size=11, bold=True)
        draw_text(parts, margin, page_height - 76, "Transaction statement", size=21, bold=True)
        draw_text(
            parts,
            margin,
            page_height - 96,
            f"Generated {generated}  |  {len(transactions)} transactions",
            size=8,
            color="0.38 0.42 0.48",
        )
        draw_text(
            parts,
            margin,
            page_height - 118,
            summary,
            size=8,
            color="0.38 0.42 0.48",
            max_width=content_width,
        )
        table_top = page_height - 142
        header_bottom = table_top - 26
        parts.extend(
            [
                f"0.07 0.07 0.08 rg {margin} {header_bottom} {content_width} 26 re f",
                "1 1 1 rg",
            ]
        )
        x = margin
        for title, width in zip(headers, column_widths, strict=True):
            draw_text(parts, x + 7, header_bottom + 9, title, size=7, color="1 1 1", bold=True)
            x += width
        y_top = header_bottom
        for index, row in enumerate(page_rows):
            y_bottom = y_top - row_height
            background = "1 1 1" if index % 2 == 0 else "0.94 0.95 0.96"
            parts.append(f"{background} rg {margin} {y_bottom} {content_width} {row_height} re f")
            parts.append(
                f"0.84 0.86 0.89 RG 0.45 w {margin} {y_bottom} m "
                f"{page_width - margin} {y_bottom} l S"
            )
            x = margin
            for cell_index, (value, width) in enumerate(zip(row, column_widths, strict=True)):
                if cell_index == 5:
                    approx = len(ascii_text(value)) * 4.2
                    draw_text(
                        parts,
                        x + width - approx - 7,
                        y_bottom + 9,
                        value,
                        size=8,
                        bold=True,
                        max_width=width - 14,
                    )
                else:
                    draw_text(parts, x + 7, y_bottom + 9, value, size=8, max_width=width - 14)
                x += width
            y_top = y_bottom
        parts.append(f"0.84 0.86 0.89 RG 0.6 w {margin} 28 m {page_width - margin} 28 l S")
        draw_text(
            parts,
            margin,
            14,
            "Private by design  |  Your financial data belongs to you",
            size=7,
            color="0.38 0.42 0.48",
        )
        draw_text(
            parts,
            page_width - margin - 48,
            14,
            f"Page {page_number} of {len(pages)}",
            size=7,
            color="0.38 0.42 0.48",
        )
        page_streams.append("\n".join(parts).encode("ascii"))

    objects: list[bytes] = []
    page_ids = [5 + index * 2 for index in range(len(page_streams))]
    kids = " ".join(f"{page_id} 0 R" for page_id in page_ids)
    objects.extend(
        [
            b"<< /Type /Catalog /Pages 2 0 R >>",
            f"<< /Type /Pages /Kids [{kids}] /Count {len(page_streams)} >>".encode("ascii"),
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
            b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>",
        ]
    )
    for index, stream in enumerate(page_streams):
        page_id = 5 + index * 2
        content_id = page_id + 1
        page_object = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {page_width} {page_height}] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R >>"
        )
        objects.append(page_object.encode("ascii"))
        objects.append(
            f"<< /Length {len(stream)} >>\nstream\n".encode("ascii") + stream + b"\nendstream"
        )

    pdf = bytearray(b"%PDF-1.4\n% PennyWise\n")
    offsets = [0]
    for number, obj in enumerate(objects, start=1):
        offsets.append(len(pdf))
        pdf.extend(f"{number} 0 obj\n".encode("ascii"))
        pdf.extend(obj)
        pdf.extend(b"\nendobj\n")
    xref_offset = len(pdf)
    pdf.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("ascii"))
    for offset in offsets[1:]:
        pdf.extend(f"{offset:010} 00000 n \n".encode("ascii"))
    trailer = (
        f"trailer\n<< /Size {len(offsets)} /Root 1 0 R "
        "/Info << /Title (PennyWise transaction statement) /Author (PennyWise) >> >>\n"
        f"startxref\n{xref_offset}\n%%EOF"
    )
    pdf.extend(trailer.encode("ascii"))
    return bytes(pdf)


async def _export_response(service, file_type: str, filters: dict, search: str | None):
    transactions = await _filtered_transactions(service, **filters)
    accounts, categories = await _load_names(service)
    query = (search or "").strip().casefold()
    if query:
        transactions = [
            transaction
            for transaction in transactions
            if any(
                query in value.casefold()
                for value in (
                    transaction.description or "",
                    categories.get(transaction.category_id, "") if transaction.category_id else "",
                    accounts.get(transaction.account_id, ""),
                    accounts.get(transaction.to_account_id, "")
                    if transaction.to_account_id
                    else "",
                    transaction.transaction_type,
                )
            )
        ]
    stamp = datetime.now(UTC).strftime("%Y%m%d")
    if file_type == "csv":
        return Response(
            content=_csv_bytes(transactions, accounts, categories),
            media_type="text/csv; charset=utf-8",
            headers={
                "Content-Disposition": f'attachment; filename="pennywise-transactions-{stamp}.csv"'
            },
        )
    return Response(
        content=_pdf_bytes(transactions, accounts, categories),
        media_type="application/pdf",
        headers={
            "Content-Disposition": f'attachment; filename="pennywise-transactions-{stamp}.pdf"'
        },
    )


def _filters(
    account_id: UUID | None,
    category_id: UUID | None,
    transaction_type: str | None,
    start_date: date | None,
    end_date: date | None,
):
    return {
        "account_id": account_id,
        "category_id": category_id,
        "transaction_type": transaction_type,
        "start_date": start_date,
        "end_date": end_date,
    }


@router.get(
    "/transactions.csv",
    response_class=Response,
    responses={200: {"content": {"text/csv": {"schema": {"type": "string", "format": "binary"}}}}},
)
async def export_transactions_csv(
    service: Annotated[FinanceService, Depends(get_finance_service)],
    account_id: UUID | None = None,
    category_id: UUID | None = None,
    transaction_type: str | None = Query(default=None, pattern="^(income|expense|transfer)$"),
    start_date: date | None = None,
    end_date: date | None = None,
    search: str | None = Query(default=None, max_length=120),
) -> Response:
    return await _export_response(
        service,
        "csv",
        _filters(account_id, category_id, transaction_type, start_date, end_date),
        search,
    )


@router.get(
    "/transactions.pdf",
    response_class=Response,
    responses={
        200: {"content": {"application/pdf": {"schema": {"type": "string", "format": "binary"}}}}
    },
)
async def export_transactions_pdf(
    service: Annotated[FinanceService, Depends(get_finance_service)],
    account_id: UUID | None = None,
    category_id: UUID | None = None,
    transaction_type: str | None = Query(default=None, pattern="^(income|expense|transfer)$"),
    start_date: date | None = None,
    end_date: date | None = None,
    search: str | None = Query(default=None, max_length=120),
) -> Response:
    return await _export_response(
        service,
        "pdf",
        _filters(account_id, category_id, transaction_type, start_date, end_date),
        search,
    )
