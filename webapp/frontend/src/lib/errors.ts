// Turns an API error into a sentence the user can act on. The API answers in English; Vietnamese users get
// the translation below, English users the API text.
// shortcut: keyed by the API's English message; switch to error codes if messages start to be reworded often.
import { ApiError } from './api'
import { useI18n } from './i18n'

const VI: Record<string, string> = {
  'Current password is wrong': 'Mật khẩu hiện tại không đúng.',
  'Invalid voxel spacing or orientation in the header': 'Header của file có kích thước voxel hoặc hướng ảnh không hợp lệ.',
  'Mask version does not belong to this case': 'Phiên bản mask không thuộc ca chụp này.',
  'Model not available on the worker': 'Model này hiện không chạy được trên máy xử lý.',
  'Not a readable NIfTI file': 'Không đọc được file NIfTI.',
  'Only .nii or .nii.gz files are accepted': 'Chỉ nhận file .nii hoặc .nii.gz.',
  'Patient accounts cannot change role': 'Không được đổi vai trò của tài khoản bệnh nhân.',
  'The edited mask is not on the DWI grid': 'Mask đã sửa không cùng lưới với ảnh DWI.',
  'Unknown or unavailable model': 'Model không tồn tại hoặc chưa sẵn sàng.',
  'You cannot disable or demote your own account': 'Bạn không thể khóa hoặc hạ quyền tài khoản của chính mình.',
  'Account disabled': 'Tài khoản đã bị khóa. Hãy liên hệ quản trị viên.',
  'Invalid or expired token': 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',
  'Invalid username or password': 'Sai tên đăng nhập hoặc mật khẩu.',
  'No refresh token': 'Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.',
  'Not authenticated': 'Bạn cần đăng nhập.',
  'Session ended': 'Phiên đăng nhập đã kết thúc. Hãy đăng nhập lại.',
  'Forbidden': 'Bạn không có quyền làm thao tác này.',
  'Password change required': 'Bạn cần đổi mật khẩu trước khi tiếp tục.',
  'Case not found': 'Không tìm thấy ca chụp.',
  'Deleted patient not found': 'Không tìm thấy hồ sơ đã xóa.',
  'Deleted case not found': 'Không tìm thấy ca chụp đã xóa.',
  'Settings were changed by another administrator; reload to see them': 'Một quản trị viên khác vừa lưu cài đặt. Tải lại để xem bản mới rồi sửa tiếp.',
  'New AI jobs are paused by the administrator': 'Quản trị viên đang tạm dừng nhận lượt chạy AI mới.',
  'Storage quota reached; ask the administrator': 'Đã hết dung lượng lưu ảnh. Hãy báo quản trị viên.',
  'This Idempotency-Key was used for another patient': 'Yêu cầu bị trùng với một bệnh nhân khác. Tải lại trang rồi thử lại.',
  'A job is still queued or running for this case': 'Ca này đang có lượt AI chờ hoặc đang chạy. Đợi xong hoặc hủy lượt chờ rồi xóa.',
  'Withdraw the approval before deleting': 'Ca đã duyệt và bệnh nhân đang xem được. Thu hồi duyệt trước rồi mới xóa.',
  'Withdraw the approval before changing the study date': 'Ca đã duyệt và bệnh nhân đang xem ngày chụp này. Thu hồi duyệt trước rồi mới đổi ngày chụp.',
  'Image not found': 'Không tìm thấy ảnh.',
  'Job not found': 'Không tìm thấy lượt chạy AI.',
  'Mask not found': 'Không tìm thấy mask.',
  'No region map for this study': 'Ca chụp này chưa có bản đồ vùng atlas.',
  'No patient record': 'Tài khoản chưa gắn với hồ sơ bệnh nhân nào.',
  'Not uploaded': 'Chưa tải ảnh này lên.',
  'Patient not found': 'Không tìm thấy hồ sơ bệnh nhân.',
  'Result not found': 'Không tìm thấy kết quả.',
  'Test set not found or empty': 'Không tìm thấy bộ kiểm thử, hoặc bộ kiểm thử trống.',
  'This patient has no account': 'Bệnh nhân này chưa có tài khoản.',
  'Unknown sequence': 'Chuỗi xung không hợp lệ.',
  'User not found': 'Không tìm thấy tài khoản.',
  'A job is already queued or running for this case': 'Ca này đang có lượt chạy AI chờ hoặc đang chạy.',
  'A job is still queued or running for this patient': 'Bệnh nhân này còn lượt chạy AI chưa xong. Hãy đợi xong rồi thử lại.',
  'Already approved; withdraw first': 'Ca đã được duyệt. Hãy hủy duyệt trước.',
  'Images are locked after the AI ran; create a new case for new images': 'Ảnh đã khóa vì AI đã chạy. Muốn dùng ảnh mới, hãy tạo ca chụp mới.',
  'Not approved': 'Ca chưa được duyệt.',
  'Only a queued job can be cancelled': 'Chỉ hủy được lượt chạy đang chờ, không hủy được lượt đang chạy.',
  'Patient code already exists': 'Mã bệnh nhân đã tồn tại.',
  'Run the AI first; edits start from an existing mask': 'Hãy chạy AI trước; việc sửa bắt đầu từ một mask có sẵn.',
  'These models are already being evaluated': 'Các model này đang được đánh giá.',
  'This patient already has an account; reset its password instead': 'Bệnh nhân đã có tài khoản. Hãy đặt lại mật khẩu thay vì tạo mới.',
  "This version's volume and regions are not computed yet": 'Phiên bản này chưa tính xong thể tích và vùng não.',
  'Username already exists': 'Tên đăng nhập đã tồn tại.',
  'Wait for the running job to finish': 'Hãy đợi lượt chạy AI hiện tại xong.',
  'Withdraw the approval before editing': 'Hãy hủy duyệt trước khi sửa.',
  'Withdraw the approval before running the AI again': 'Hãy hủy duyệt trước khi chạy lại AI.',
  'Too many failed attempts. Try again later.': 'Đăng nhập sai quá nhiều lần. Hãy thử lại sau.',
}

const VI_PATTERNS: [RegExp, (m: RegExpMatchArray) => string][] = [
  [/^Expected one 3D volume, got shape (.+)$/, (m) => `Cần đúng một ảnh 3D, file này có kích thước ${m[1]}.`],
  [/^New password needs at least (\d+) characters/, (m) => `Mật khẩu mới cần ít nhất ${m[1]} ký tự, khác mật khẩu cũ và không chứa tên đăng nhập.`],
  [/^Upload first: (.+)$/, (m) => `Hãy tải lên trước: ${m[1]}.`],
  [/^(\w+) is not on the same grid as (\w+)$/, (m) => `Ảnh ${m[1]} không cùng lưới với ảnh ${m[2]}.`],
  [/^Username (.+) is taken$/, (m) => `Tên đăng nhập ${m[1]} đã có người dùng.`],
  [/^File is larger than (\d+) MB$/, (m) => `File lớn hơn ${m[1]} MB.`],
]

export function translateApiMessage(message: string): string | null {
  if (VI[message]) return VI[message]
  for (const [re, fmt] of VI_PATTERNS) {
    const m = message.match(re)
    if (m) return fmt(m)
  }
  return null
}

export function useErrorText(): (e: unknown) => string {
  const { lang, t } = useI18n()
  return (e) => {
    if (e instanceof ApiError) {
      if (e.status === 422) return t('errInvalid')  // pydantic field errors: the form shows which field
      if (e.status >= 500 && e.status !== 507) return t('errServer')  // 507: storage quota, a message for the user
      return (lang === 'vi' && translateApiMessage(e.message)) || e.message
    }
    if (e instanceof TypeError) return t('errNetwork')  // fetch failed: offline or server down
    return String((e as Error)?.message ?? e)
  }
}
