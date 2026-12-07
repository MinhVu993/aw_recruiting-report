/**
 * Utilities for Demand (Chỉ tiêu / Nhu cầu tuyển dụng)
 * Single-factory mode: always 'aw' (AW).
 */

export function getDemandLoc(_demUnit?: string | null): "aw" {
  return "aw";
}

/**
 * Normalized factory display code ('AW')
 */
export function getDemandLocUpper(_demUnit?: string | null): "AW" {
  return "AW";
}

export interface DemandStatusSource {
  dem_amount?: number | null;
  demAmount?: number | null;
  dem_recruited?: number | null;
  demRecruited?: number | null;
  stocknumber?: number | null;
  dem_fulfilled?: string | null;
  demFulfilled?: string | null;
  dem_fullfilldate?: string | null;
  demFullfilldate?: string | null;
  dem_cancel_date?: string | null;
  demCancelDate?: string | null;
  dem_pause_start_at?: string | null;
  demPauseStartAt?: string | null;
  dem_pause_end_at?: string | null;
  demPauseEndAt?: string | null;
  status?: string | null;
}

export type DemandStatusCode = "closed" | "on_hold" | "recruiting";

/**
 * Kiểm tra xem chỉ tiêu tuyển dụng đã kết thúc (hoàn thành, hủy, hoặc chỉ tiêu bằng 0) hay chưa.
 * Một chỉ tiêu được coi là "closed" (Đã kết thúc) khi:
 * 1. status === "closed"
 * 2. dem_fulfilled === "yes"
 * 3. Đã có ngày hoàn thành (dem_fullfilldate)
 * 4. Đã có thông tin hủy yêu cầu (dem_cancel_date)
 * 5. Số lượng yêu cầu bằng 0 (dem_amount === 0)
 * 6. Đã tuyển đủ hoặc vượt số lượng yêu cầu (dem_recruited >= dem_amount và dem_amount > 0)
 * 7. Còn thiếu bằng 0 (stocknumber <= 0)
 */
export function isDemandClosed(item: DemandStatusSource): boolean {
  if (!item) return false;
  if (item.status === "closed") return true;

  const fulfilled = item.dem_fulfilled ?? item.demFulfilled;
  if (fulfilled === "yes") return true;

  const fullfillDate = item.dem_fullfilldate ?? item.demFullfilldate;
  if (fullfillDate && fullfillDate !== "-" && fullfillDate !== "no") return true;

  const cancelDate = item.dem_cancel_date ?? item.demCancelDate;
  if (cancelDate && cancelDate !== "-" && cancelDate !== "no") return true;

  const amount = Number(item.dem_amount ?? item.demAmount ?? 0);
  const recruited = Number(item.dem_recruited ?? item.demRecruited ?? 0);
  const stock = Number(item.stocknumber ?? Math.max(0, amount - recruited));

  // Khi số lượng yêu cầu là 0 -> Đã kết thúc / không còn nhu cầu tuyển
  if (amount === 0) return true;

  // Khi còn thiếu là 0 hoặc đã tuyển đủ
  if (amount > 0 && (recruited >= amount || stock <= 0)) return true;

  return false;
}

/**
 * Kiểm tra xem chỉ tiêu tuyển dụng có đang tạm dừng hay không.
 * Được tính là on_hold khi có ngày bắt đầu tạm dừng (dem_pause_start_at)
 * và chưa có ngày kết thúc (dem_pause_end_at) hoặc hôm nay <= dem_pause_end_at.
 */
export function isDemandOnHold(item: DemandStatusSource): boolean {
  if (!item) return false;
  if (isDemandClosed(item)) return false;
  if (item.status === "on_hold") return true;

  const rawStart = item.dem_pause_start_at ?? item.demPauseStartAt;
  const pauseStart = String(rawStart || "").trim();
  if (!pauseStart || pauseStart === "-" || pauseStart === "no") return false;

  const rawEnd = item.dem_pause_end_at ?? item.demPauseEndAt;
  const pauseEnd = String(rawEnd || "").trim();
  if (!pauseEnd || pauseEnd === "-" || pauseEnd === "no") return true;

  const todayStr = new Date().toISOString().slice(0, 10);
  return todayStr <= pauseEnd.slice(0, 10);
}

/**
 * Trả về mã trạng thái chuẩn: 'closed' | 'on_hold' | 'recruiting'
 */
export function getDemandStatusCode(item: DemandStatusSource): DemandStatusCode {
  if (isDemandClosed(item)) return "closed";
  if (isDemandOnHold(item)) return "on_hold";
  return "recruiting";
}

/**
 * Tính phần trăm đáp ứng nhu cầu tuyển dụng (0 - 100).
 */
export function calculateDemandPct(item: DemandStatusSource): number {
  if (!item) return 0;
  const amount = Number(item.dem_amount ?? item.demAmount ?? 0);
  const recruited = Number(item.dem_recruited ?? item.demRecruited ?? 0);

  if (isDemandClosed(item)) {
    if (amount <= 0) return 100;
    return Math.max(100, Math.round((recruited / amount) * 100));
  }

  if (amount <= 0) return 0;
  return Math.round((recruited / amount) * 100);
}

