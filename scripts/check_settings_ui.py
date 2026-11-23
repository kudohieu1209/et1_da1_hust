"""Settings regression checks with synthetic data; never mutate real student chats.

Run after building: backend/.venv/bin/python scripts/check_settings_ui.py
"""
import functools
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / 'tmp' / 'settings-ui'


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def main():
    OUTPUT.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(QuietHandler, directory=str(ROOT / 'frontend/dist')))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}'
    account = {'student_id': '20221234', 'student_name': 'Sinh viên kiểm thử', 'class_name': 'Điện tử - K67', 'program_code': 'ET1', 'auth_provider': 'ctt'}
    profile = {'info': account.copy(), 'transcript': [{'code': 'ET2030', 'credits': 3, 'letter_grade': 'B', 'is_passed': True}]}
    chats = [{'id': 'active', 'title': 'Đoạn chat đang mở', 'is_archived': False, 'updated_at': '2026-11-21T10:00:00Z', 'messages': []}, {'id': 'archived', 'title': 'Đoạn chat đã lưu', 'is_archived': True, 'updated_at': '2026-11-21T10:00:00Z', 'messages': []}]
    state = {'fail_load': False, 'fail_delete': False, 'memory': {'enabled': False}, 'mutations': []}
    errors = []

    def api(route):
        request = route.request
        parsed = urlparse(request.url)
        path = parsed.path.removeprefix('/api/')
        method = request.method
        status, data = 200, {}
        if path == 'auth/me': data = account
        elif path == 'student/profile': data = profile
        elif path == 'student/audit': data = {'student_info': account, 'total_credits_required': 126, 'total_credits_completed': 3, 'cpa': 3.0}
        elif path == 'student/profile/update':
            profile['info'].update(request.post_data_json)
            data = {'profile': profile}
        elif path == 'student/tracks': data = {'tracks': []}
        elif path == 'student/memory':
            if method == 'PUT': state['memory'] = request.post_data_json
            data = state['memory']
        elif path == 'programs': data = {'programs': [{'admission_code': 'ET1', 'name': 'Điện tử', 'faculty': 'Trường Điện - Điện tử', 'supported_cohorts': ['K67']}]}
        elif path == 'auth/ctt/capabilities': data = {'available': False}
        elif path == 'student/school-services': data = {'sections': {'timetable': {'status': 'not_synced', 'records': []}, 'tuition': {'status': 'not_synced', 'records': []}}}
        elif path == 'student/english-standard': data = {'has_data': False, 'latest': None, 'history': [], 'notes': []}
        elif path == 'student/import': data = {'status': 'success', 'message': 'Đã nhập bảng điểm'}
        elif path == 'conversations' and method == 'GET':
            if parsed.query and state['fail_load']: status, data = 500, {'detail': 'Synthetic failure'}
            else: data = {'conversations': [c for c in chats if parsed.query or not c['is_archived']]}
        elif path.startswith('conversations'):
            state['mutations'].append((method, path))
            if path == 'conversations/archive-all':
                for chat in chats: chat['is_archived'] = True
                data = {'archived': len(chats)}
            elif path == 'conversations' and method == 'DELETE':
                if state['fail_delete']: status, data = 500, {'detail': 'Không thể xóa dữ liệu thử nghiệm'}
                else: data = {'deleted': len(chats)}; chats.clear()
            else:
                chat = next((c for c in chats if c['id'] == path.split('/')[-1]), None)
                if chat:
                    if method == 'PATCH': chat.update(request.post_data_json)
                    elif method == 'DELETE': chats.remove(chat)
                    data = chat
                else: status = 404
        route.fulfill(status=status, content_type='application/json', body=json.dumps(data))

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(channel='chrome', headless=True)
            page = browser.new_page(viewport={'width': 1280, 'height': 900})
            page.on('pageerror', lambda error: errors.append(str(error)))
            page.route('**/api/**', api)

            def open_settings():
                if page.viewport_size['width'] <= 768:
                    page.get_by_role('button', name='Mở thanh bên', exact=True).click()
                page.locator('.account-trigger').click()
                page.get_by_role('menuitem', name='Cài đặt', exact=True).click()
                expect(page.get_by_role('dialog', name='Cài đặt', exact=True)).to_be_visible()

            def section(name):
                page.get_by_role('tab' if page.viewport_size['width'] > 768 else 'button', name=name, exact=True).click()

            def no_overflow():
                assert page.locator('.settings-page').evaluate('(el) => el.scrollWidth <= el.clientWidth')
                assert page.locator('.settings-content-scroll').evaluate('(el) => el.scrollWidth <= el.clientWidth')

            page.goto(base + '/?chat=active')
            expect(page.locator('.account-trigger')).to_be_visible()
            open_settings()
            box = page.locator('.settings-page').bounding_box()
            assert box['width'] == 1280 and box['height'] == 900 and box['x'] == 0
            assert parse_qs(urlparse(page.url).query)['chat'] == ['active']
            for choice in ['Tối', 'Sáng']:
                page.get_by_role('radio', name=choice, exact=True).click()
                page.screenshot(animations='disabled', path=str(OUTPUT / f'desktop-{choice}.png'))
            page.get_by_role('radio', name='English', exact=True).click()
            expect(page.get_by_role('heading', name='General', exact=True)).to_be_visible()
            page.get_by_role('radio', name='Tiếng Việt', exact=True).click()
            page.get_by_role('tab', name='Chung', exact=True).focus()
            page.keyboard.press('ArrowDown')
            expect(page.get_by_role('heading', name='Hồ sơ', exact=True)).to_be_visible()
            expect(page.get_by_text('Trường Điện - Điện tử', exact=True)).to_be_visible()
            expect(page.get_by_text('#20221234', exact=True)).to_be_visible()
            # QR and Barcode cards render on white background even in dark theme
            page.get_by_role('button', name='Phóng to mã QR của MSSV 20221234', exact=True).click()
            expect(page.get_by_role('dialog', name='Mã QR sinh viên 20221234', exact=True)).to_be_visible()
            page.keyboard.press('Escape')
            expect(page.get_by_role('dialog', name='Mã QR sinh viên 20221234', exact=True)).to_have_count(0)
            page.get_by_role('button', name='Chỉnh sửa', exact=True).click()
            page.locator('#settings-display-name').fill('Tên đã sửa')
            page.locator('#settings-phone').fill('invalid-phone')
            page.get_by_role('button', name='Lưu', exact=True).click()
            expect(page.get_by_role('alert')).to_contain_text('Số điện thoại không hợp lệ')
            page.locator('#settings-phone').fill('0912 345 678')
            page.locator('#settings-dob').fill('2004-08-15')
            page.locator('#settings-personal-email').fill('an.personal@example.com')
            page.locator('#settings-education-level').select_option('Cử nhân')
            page.get_by_role('button', name='Lưu', exact=True).click()
            expect(page.get_by_text('Đã lưu hồ sơ', exact=True)).to_be_visible()
            expect(page.get_by_text('15/08/2004', exact=True)).to_be_visible()
            expect(page.get_by_text('Cử nhân - K67', exact=True)).to_be_visible()
            # Link from profile to CTT sync section
            page.get_by_role('link', name='Cập nhật trong Kết nối CTT').first.click()
            expect(page.get_by_role('heading', name='Kết nối CTT', exact=True)).to_be_visible()
            expect(page.get_by_text('Cổng thông tin đào tạo (CTT HUST)', exact=True)).to_be_visible()
            expect(page.get_by_text('Bảng điểm', exact=True)).to_be_visible()
            expect(page.get_by_text('Lịch học', exact=True)).to_be_visible()
            expect(page.get_by_text('Lịch thi', exact=True)).to_be_visible()
            expect(page.get_by_text('Học phí', exact=True)).to_be_visible()
            page.get_by_text('Cách khác: dán bảng điểm thủ công', exact=True).click()
            expect(page.locator('#school-paste-textarea')).to_be_visible()
            page.get_by_role('button', name='Điền bảng điểm mẫu', exact=True).click()
            assert 'ET2040' in page.locator('#school-paste-textarea').input_value()
            page.screenshot(animations='disabled', path=str(OUTPUT / 'desktop-school-sync.png'))
            section('Cá nhân hóa')
            page.get_by_role('switch').click()
            page.get_by_role('button', name='Lưu mục tiêu', exact=True).click()
            expect(page.get_by_text('Đã lưu mục tiêu học tập.', exact=True)).to_be_visible()
            assert state['memory']['enabled'] is True
            # Modal focus cannot tab out; Escape closes to the original chat URL.
            buttons = page.locator('.settings-page button:visible')
            buttons.last.focus(); page.keyboard.press('Tab')
            assert page.evaluate("document.querySelector('.settings-page').contains(document.activeElement)")
            page.keyboard.press('Escape')
            expect(page.locator('.settings-page')).to_have_count(0)
            assert 'settings' not in page.url
            assert page.locator('.account-trigger').evaluate('(el) => el === document.activeElement')
            open_settings(); page.go_back(); expect(page.locator('.settings-page')).to_have_count(0)
            open_settings(); section('Dữ liệu & đoạn chat')
            page.get_by_role('button', name='Khôi phục: Đoạn chat đã lưu', exact=True).click()
            expect(page.get_by_text('Chưa có đoạn chat đã lưu trữ', exact=True)).to_be_visible()
            page.get_by_role('button', name='Lưu trữ tất cả', exact=True).click()
            dialog = page.get_by_role('alertdialog')
            dialog.get_by_role('button', name='Lưu trữ tất cả', exact=True).click()
            expect(page.get_by_role('button', name='Khôi phục: Đoạn chat đang mở', exact=True)).to_be_visible()
            assert 'chat=' not in page.url
            page.get_by_role('button', name='Xóa: Đoạn chat đã lưu', exact=True).click()
            page.keyboard.press('Escape')
            expect(page.get_by_role('alertdialog')).to_have_count(0)
            expect(page.locator('.settings-page')).to_be_visible()
            page.get_by_role('button', name='Xóa: Đoạn chat đã lưu', exact=True).click()
            page.get_by_role('alertdialog').get_by_role('button', name='Xóa vĩnh viễn', exact=True).click()
            expect(page.get_by_role('button', name='Khôi phục: Đoạn chat đã lưu', exact=True)).to_have_count(0)
            page.get_by_role('button', name='Xóa tất cả', exact=True).click()
            state['fail_delete'] = True
            page.get_by_role('alertdialog').get_by_role('button', name='Xóa vĩnh viễn', exact=True).click()
            expect(page.get_by_role('alertdialog').get_by_role('alert')).to_be_visible()
            assert len(chats) == 1
            state['fail_delete'] = False
            page.get_by_role('alertdialog').get_by_role('button', name='Xóa vĩnh viễn', exact=True).click()
            expect(page.get_by_text('Chưa có đoạn chat đã lưu trữ', exact=True)).to_be_visible()
            assert not chats
            page.keyboard.press('Escape'); expect(page.locator('.settings-page')).to_have_count(0)
            assert 'chat=' not in page.url, 'Back must not resurrect a deleted/archived active chat URL'
            # Direct links close locally and preserve unrelated URL data.
            page.goto(base + '/?settings=account&source=test')
            expect(page.get_by_role('heading', name='Tài khoản & bảo mật', exact=True)).to_be_visible()
            page.keyboard.press('Escape'); expect(page.locator('.settings-page')).to_have_count(0)
            assert 'source=test' in page.url and 'settings' not in page.url
            page.goto(base + '/?settings=school')
            expect(page.get_by_role('heading', name='Kết nối CTT', exact=True)).to_be_visible()
            page.keyboard.press('Escape'); expect(page.locator('.settings-page')).to_have_count(0)
            assert 'settings' not in page.url
            # Mobile list -> detail -> Back -> list -> Back -> app.
            page.set_viewport_size({'width': 390, 'height': 844})
            page.reload()
            open_settings()
            expect(page.locator('.settings-mobile-list')).to_be_visible()
            page.screenshot(animations='disabled', path=str(OUTPUT / 'mobile-list.png'))
            section('Chung'); expect(page.get_by_role('radiogroup', name='Giao diện')).to_be_visible()
            no_overflow()
            page.get_by_role('radio', name='Tối', exact=True).click()
            page.screenshot(animations='disabled', path=str(OUTPUT / 'mobile-dark.png'))
            page.go_back(); expect(page.locator('.settings-mobile-list')).to_be_visible()
            section('Kết nối CTT')
            expect(page.get_by_text('Cổng thông tin đào tạo (CTT HUST)', exact=True)).to_be_visible()
            no_overflow()
            page.screenshot(animations='disabled', path=str(OUTPUT / 'mobile-school.png'))
            page.go_back(); expect(page.locator('.settings-mobile-list')).to_be_visible()
            page.go_back(); expect(page.locator('.settings-page')).to_have_count(0)
            open_settings(); section('Dữ liệu & đoạn chat'); no_overflow()
            page.get_by_role('button', name='Đóng', exact=True).click()
            expect(page.locator('.settings-page')).to_have_count(0)
            # Direct mobile link and failed archived-list retry.
            state['fail_load'] = True
            page.goto(base + '/?settings=data')
            expect(page.get_by_role('alert')).to_be_visible()
            state['fail_load'] = False
            page.get_by_role('button', name='Thử lại', exact=True).click()
            expect(page.get_by_text('Chưa có đoạn chat đã lưu trữ', exact=True)).to_be_visible()
            page.get_by_role('button', name='Quay lại danh sách cài đặt', exact=True).click()
            expect(page.locator('.settings-mobile-list')).to_be_visible()
            section('Chung'); page.get_by_role('radio', name='Sáng', exact=True).click()
            page.screenshot(animations='disabled', path=str(OUTPUT / 'mobile-light.png'))
            page.get_by_role('button', name='Đóng', exact=True).click()
            expect(page.locator('.settings-page')).to_have_count(0)
            assert 'settings' not in page.url
            assert not errors, errors
            browser.close()
        print(f'Settings UI checks passed; screenshots: {OUTPUT}')
    finally:
        server.shutdown()


if __name__ == '__main__':
    main()
