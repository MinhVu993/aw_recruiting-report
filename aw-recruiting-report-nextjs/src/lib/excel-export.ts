import * as XLSX from "xlsx";

/**
 * Format Date sang chuoi hien thi tren Excel (dd/mm/yyyy)
 */
export function formatExcelDate(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = new Date(date);
  if (isNaN(d.getTime())) return "";
  return d.toLocaleDateString("vi-VN");
}

export function exportCandidatesToWorkbook(candidates: any[]) {
  const formattedData = candidates.map((c, idx) => ({
    "STT": idx + 1,
    "Họ và Tên": c.candidateName || "",
    "Mã Thẻ (EMPNO)": c.newEmpno || c.empno || "",
    "Số CCCD": c.empId || c.cccd || "",
    "Ngày Sinh": formatExcelDate(c.dateOfBirth),
    "Giới Tính": c.gender || "Nam",
    "Số Điện Thoại": c.commTel || c.regTel || c.phone || "",
    "Bp. duyệt": (c.loc || "AW").toUpperCase(),
    "Phòng Ban / Bp. duyệt Con": c.tmpDepartid || c.dept || "",
    "Chức Danh": c.position || c.subPosition || c.duty || "",
    "Quê Quán": c.birthProvince || "",
    "Địa Chỉ Thường Trú": c.regAddress || c.addressPermanent || "",
    "Ngày vào làm": formatExcelDate(c.actEnDate || c.inDate),
    "Trạng Thái": c.reg === "yes" ? "Đã xác nhận" : "Tiếp nhận",
  }));

  const worksheet = XLSX.utils.json_to_sheet(formattedData);

  // Can chinh do rong cot
  worksheet["!cols"] = [
    { wch: 6 },  // STT
    { wch: 25 }, // Ho ten
    { wch: 15 }, // Ma the
    { wch: 16 }, // CCCD
    { wch: 12 }, // Ngay sinh
    { wch: 10 }, // Gioi tinh
    { wch: 14 }, // Dien thoai
    { wch: 8 },  // Bp. duyet
    { wch: 22 }, // Phong ban
    { wch: 20 }, // Chuc danh
    { wch: 18 }, // Que quan
    { wch: 35 }, // Dia chi
    { wch: 14 }, // Ngay nhan
    { wch: 16 }, // Trang thai
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "Candidates");
  return workbook;
}

export function exportCandidatesToBuffer(candidates: any[]): Buffer {
  const workbook = exportCandidatesToWorkbook(candidates);
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/**
 * Xuat mang du lieu ra file Excel (.xlsx) chuan
 */
export function exportCandidatesToExcel(candidates: any[], fileName: string = "Danh_Sach_Ung_Vien") {
  const workbook = exportCandidatesToWorkbook(candidates);
  XLSX.writeFile(workbook, `${fileName}_${new Date().toISOString().split("T")[0]}.xlsx`);
}

function cleanVal(val: unknown): string {
  if (val === null || val === undefined) return "";
  const s = String(val).trim();
  return s === "no" ? "" : s;
}

function formatHrmDate(val: unknown): string {
  const s = cleanVal(val);
  if (!s) return "";
  return s.split("T")[0].replace(/-/g, "");
}

function formatGenderExport(val: unknown): string {
  const s = cleanVal(val).toLowerCase();
  if (s === "1" || s === "f" || s === "nữ" || s === "female") return "1";
  if (s === "0" || s === "m" || s === "nam" || s === "male") return "0";
  return cleanVal(val);
}

/**
 * Xuat file import chuan HRM (HUM0020100A) giong legacy pages/index.vue exportHrm()
 */
export function exportHrmToBuffer(candidates: any[]): Buffer {
  const wb = XLSX.utils.book_new();

  const headers = [
    ["Hồ sơ cơ bản CNV"],
    [
      "USERNO", "SYS_VIEWID", "SYS_NAME", "SYS_ENGNAME", "IDNO", "TMP_IDYCLASSID", "TMP_DEPARTID",
      "TMP_DECCOMPANYID", "TMP_DUTYID", "TMP_CATEGORYID", "TMP_LEVELID", "TMP_RANKID", "ONBOARDDATE",
      "TMP_COUNTRYID", "IDTYPE", "BIRTHDATE", "SEX", "MARRAGE", "TMP_OTHER_BIRTHPLAID",
      "TMP_PROVINCID", "TMP_EDUBGID", "REGADDRESS", "MOIBLE", "COMMTEL", "TMP_ETHNICID", "CONT_DATE",
      "TMP_C_ADDRID", "EMAIL1",
    ],
    [
      "STT tùy chỉnh", "Số thẻ CNV", "Họ tên(Việt)", "Họ tên(Anh)", "Số CMND/CC",
      "Cài thông số", "BP Kế toán", "Cty đăng ký", "Chức vụ", "Loại CV", "Bậc CV", "Cấp CV",
      "Ngày dự nhận việc", "Quốc tịch", "Số chứng nhận", "Ngày sinh", "Giới tính",
      "Hôn nhân", "Nơi sinh khác", "Tỉnh thành", "Học vấn", "ĐC hộ khẩu", "ĐT di động", "Điện thoại",
      "Dân tộc", "Ngày cấp", "Nơi cấp", "EMAIL1",
    ],
    [
      "Hướng dẫn cột", "", "", "", "", "", "", "", "", "", "", "", "", "",
      "0:0:Cá nhân trong nước1:1:Đoàn thể DN3:3:Ngoại kiều hoặc công dân TQ có mặt tại ĐL đủ 183 ngày5:5:Công dân TQ có mặt tại ĐL chưa đủ 183 ngày6:6:ĐV tại nước TQ7:7:Ngoại kiều có mặt tại ĐL chưa đủ 183 ngày8:8:Pháp nhân,Đoàn thể hoặc TC khác của tổng tổ chức ngoài lãnh thổ ĐL9:9:Người chịu thuế là cá nhân trong nước có mặt tại ĐL chưa đủ 183 ngày nhưng đã đóng tài khoản10:A:Người chịu thuế là ngoại kiều hoặc công dân TQ làm CV trên tàu đánh cá ĐL có mặt tại ĐL đủ 183 ngày và không thẻ tạm trú.",
      "",
      "99:0:Nam1:Nữ",
      "99:0:Chưa kết hôn1:Đã kết hôn",
      "", "", "", "", "", "", "", "", "", "",
    ],
  ];

  const rows = candidates.map((item) => [
    "",
    cleanVal(item.newEmpno),
    cleanVal(item.candidateName),
    cleanVal(item.candidateName),
    cleanVal(item.empId),
    cleanVal(item.tmpIdyclass),
    cleanVal(item.tmpDepartid),
    cleanVal(item.tmpSiteid),
    cleanVal(item.tmpDutyid),
    cleanVal(item.tmpCategoryid),
    cleanVal(item.tmpLevelid),
    cleanVal(item.tmpRankid),
    formatHrmDate(item.exEnDate),
    cleanVal(item.national) || "VN",
    "",
    formatHrmDate(item.dateOfBirth),
    formatGenderExport(item.gender),
    cleanVal(item.marrage) || "0",
    cleanVal(item.birthProvince),
    cleanVal(item.province),
    cleanVal(item.edu),
    cleanVal(item.regAddress),
    cleanVal(item.regTel),
    cleanVal(item.commTel),
    cleanVal(item.ethnic) || "A",
    formatHrmDate(item.datecccd),
    cleanVal(item.birthProvince),
    cleanVal(item.email),
  ]);

  const ws = XLSX.utils.aoa_to_sheet([...headers, ...rows]);
  const textCols = [1, 4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25, 26];
  if (ws["!ref"]) {
    const range = XLSX.utils.decode_range(ws["!ref"]);
    for (const col of textCols) {
      for (let r = range.s.r + 4; r <= range.e.r; r++) {
        const ref = XLSX.utils.encode_cell({ r, c: col });
        if (!ws[ref]) continue;
        ws[ref].z = "@";
        ws[ref].t = "s";
      }
    }
  }
  ws["!cols"] = Array(28).fill({ wch: 15 });
  XLSX.utils.book_append_sheet(wb, ws, "HUM0020100A");

  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

/**
 * Xuat tat ca cot du lieu ung vien giong legacy pages/index.vue exporFullData()
 */
export function exportAllCandidatesToBuffer(
  candidates: any[],
  lookups?: {
    dutyMap?: Map<string, string>;
    sourceMap?: Map<string, string>;
  }
): Buffer {
  const dutyMap = lookups?.dutyMap;
  const sourceMap = lookups?.sourceMap;

  const formattedData = candidates.map((item, index) => {
    const rawSource = cleanVal(item.recruSource);
    const sourceName = rawSource
      ? sourceMap?.get(rawSource) || sourceMap?.get(rawSource.toLowerCase()) || rawSource
      : "";
    const dutyName = item.tmpDutyid ? dutyMap?.get(item.tmpDutyid) || item.tmpDutyid : "";

    return {
      "No": index + 1,
      "Key in": cleanVal(item.keyInDate),
      "Demand ID": cleanVal(item.empDemandid),
      "Name": cleanVal(item.candidateName),
      "Birth day": cleanVal(item.dateOfBirth),
      "Sex": cleanVal(item.gender),
      "ID no": cleanVal(item.empId),
      "Position": cleanVal(item.position),
      "Department": cleanVal(item.applyDp),
      "HR interview date": cleanVal(item.hrIvDate),
      "HR accept date": cleanVal(item.hrAcDate),
      "Department interview date": cleanVal(item.dpIvDate),
      "Department accept date": cleanVal(item.dpAcDate),
      "HR accept": cleanVal(item.hrAcQu),
      "Department accept": cleanVal(item.dpAcQu),
      "Register": cleanVal(item.reg),
      "Expected date": cleanVal(item.exEnDate),
      "Actual date": cleanVal(item.actEnDate),
      "Recruit source": sourceName,
      "VG work times": cleanVal(item.vgWorkTimes),
      "Old employee no": cleanVal(item.oldEmpno),
      "Re VG from": cleanVal(item.reVgFrom),
      "CV received at": cleanVal(item.cvReceivedAt),
      "Salary signed at": cleanVal(item.salarySignedAt),
      "Note": cleanVal(item.note),
      "School": cleanVal(item.school),
      "Sub position": cleanVal(item.subPosition),
      "Employee demand ID": cleanVal(item.empDemandid),
      "Created by": cleanVal(item.userInput),
      "Updated by": cleanVal(item.userUpdate),
      "Register tel": cleanVal(item.regTel),
      "Register address": cleanVal(item.regAddress),
      "Communication tel": cleanVal(item.commTel),
      "Communication address": cleanVal(item.commAddress),
      "National": cleanVal(item.national),
      "New employee no": cleanVal(item.newEmpno),
      "Temporary ID class": cleanVal(item.tmpIdyclass),
      "Department ID": cleanVal(item.tmpDepartid),
      "Duty ID": dutyName,
      "Category ID": cleanVal(item.tmpCategoryid),
      "Level ID": cleanVal(item.tmpLevelid),
      "Rank ID": cleanVal(item.tmpRankid),
      "Site ID": cleanVal(item.tmpSiteid),
      "Work area ID": cleanVal(item.tmpWorkareaid),
      "Is direct": cleanVal(item.isdirect),
      "Country ID": cleanVal(item.countryid),
      "Marriage": cleanVal(item.marrage),
      "Birth province": cleanVal(item.birthProvince),
      "Province": cleanVal(item.province),
      "Education": cleanVal(item.edu),
      "Probation": cleanVal(item.probation),
      "CCCD date": cleanVal(item.datecccd),
      "Reason": cleanVal(item.reason),
      "Change date": cleanVal(item.changeEnDate),
    };
  });

  const worksheet = XLSX.utils.json_to_sheet(formattedData);
  // Giu nguyen so 0 o dau cho cac cot ma/CCCD/SDT
  if (worksheet["!ref"]) {
    const range = XLSX.utils.decode_range(worksheet["!ref"]);
    for (let r = range.s.r + 1; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        if (c === 0) continue; // STT giu dang so
        const ref = XLSX.utils.encode_cell({ r, c });
        if (worksheet[ref] && worksheet[ref].v !== "") {
          worksheet[ref].z = "@";
          worksheet[ref].t = "s";
        }
      }
    }
  }

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, "All data");
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
