#ifndef UNICODE
#define UNICODE
#endif
#ifndef _UNICODE
#define _UNICODE
#endif
#include <windows.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <objbase.h>
#include <stdio.h>
#include <wchar.h>

#define APP_CLASS L"WinPulseNativeWindow"
#define ID_METRICS 100
#define ID_LAUNCH 101
#define ID_FOLDER 102
#define ID_CLOSE 103
#define ID_TIMER 1

static wchar_t install_dir[MAX_PATH];

static int join_path(wchar_t *output, size_t capacity, const wchar_t *left, const wchar_t *right) {
    int written = swprintf(output, capacity, L"%ls\\%ls", left, right);
    return written > 0 && (size_t)written < capacity;
}

static int module_directory(wchar_t *output, size_t capacity) {
    wchar_t path[MAX_PATH];
    DWORD length = GetModuleFileNameW(NULL, path, MAX_PATH);
    if (!length || length >= MAX_PATH) return 0;
    wchar_t *slash = wcsrchr(path, L'\\');
    if (!slash) return 0;
    *slash = L'\0';
    int written = swprintf(output, capacity, L"%ls", path);
    return written > 0 && (size_t)written < capacity;
}

static int find_python(wchar_t *output, size_t capacity) {
    const wchar_t *names[] = {L"python.exe", L"pythonw.exe"};
    for (size_t i = 0; i < sizeof(names) / sizeof(names[0]); ++i) {
        DWORD length = SearchPathW(NULL, names[i], NULL, (DWORD)capacity, output, NULL);
        if (length && length < capacity) return 1;
    }
    return 0;
}

static void launch_full_app(HWND owner) {
    wchar_t python[MAX_PATH];
    if (!find_python(python, MAX_PATH)) {
        MessageBoxW(owner,
            L"Python 3.11+ was not found on PATH. Install Python and the packages in requirements.txt, then try again.",
            L"WinPulse Python runtime required", MB_OK | MB_ICONWARNING);
        return;
    }
    wchar_t launcher[MAX_PATH];
    if (!join_path(launcher, MAX_PATH, install_dir, L"launch.py")) return;
    wchar_t parameters[MAX_PATH + 2];
    int written = swprintf(parameters, MAX_PATH + 2, L"\"%ls\"", launcher);
    if (written <= 0 || (size_t)written >= sizeof(parameters) / sizeof(parameters[0])) return;
    HINSTANCE result = ShellExecuteW(owner, L"open", python, parameters, install_dir, SW_SHOW);
    if ((INT_PTR)result <= 32) {
        MessageBoxW(owner,
            L"The Python launcher could not be started. Check the Python installation and requirements.txt.",
            L"WinPulse launch error", MB_OK | MB_ICONERROR);
    }
}

static void update_metrics(HWND metrics) {
    MEMORYSTATUSEX memory;
    memory.dwLength = sizeof(memory);
    wchar_t text[512];
    if (GlobalMemoryStatusEx(&memory)) {
        double total = (double)memory.ullTotalPhys / 1073741824.0;
        double available = (double)memory.ullAvailPhys / 1073741824.0;
        double used = total - available;
        int percent = memory.dwMemoryLoad;
        ULARGE_INTEGER free_bytes;
        free_bytes.QuadPart = 0;
        int has_disk = GetDiskFreeSpaceExW(install_dir, &free_bytes, NULL, NULL);
        double free_gb = (double)free_bytes.QuadPart / 1073741824.0;
        swprintf(text, 512,
            L"Native Win32 monitor (real Windows API values)\nMemory: %.1f / %.1f GB used (%d%%)\nDisk free: %ls",
            used, total, percent, has_disk ? L"available" : L"unavailable");
        if (has_disk) {
            swprintf(text, 512,
                L"Native Win32 monitor (real Windows API values)\nMemory: %.1f / %.1f GB used (%d%%)\nDisk free: %.1f GB",
                used, total, percent, free_gb);
        }
    } else {
        swprintf(text, 512, L"Windows memory metrics are unavailable.");
    }
    SetWindowTextW(metrics, text);
}

static LRESULT CALLBACK app_window_proc(HWND window, UINT message, WPARAM wparam, LPARAM lparam) {
    switch (message) {
        case WM_CREATE: {
            HWND metrics = CreateWindowExW(0, L"STATIC",
                L"WinPulse native launcher and monitor",
                WS_CHILD | WS_VISIBLE, 20, 20, 560, 105, window, (HMENU)ID_METRICS, NULL, NULL);
            CreateWindowExW(0, L"BUTTON", L"Launch Python Suite",
                WS_CHILD | WS_VISIBLE | BS_PUSHBUTTON, 20, 145, 180, 34, window, (HMENU)ID_LAUNCH, NULL, NULL);
            CreateWindowExW(0, L"BUTTON", L"Open Install Folder",
                WS_CHILD | WS_VISIBLE | BS_PUSHBUTTON, 215, 145, 180, 34, window, (HMENU)ID_FOLDER, NULL, NULL);
            CreateWindowExW(0, L"BUTTON", L"Close",
                WS_CHILD | WS_VISIBLE | BS_PUSHBUTTON, 410, 145, 170, 34, window, (HMENU)ID_CLOSE, NULL, NULL);
            SetTimer(window, ID_TIMER, 3000, NULL);
            update_metrics(metrics);
            return 0;
        }
        case WM_TIMER:
            if (wparam == ID_TIMER) update_metrics(GetDlgItem(window, ID_METRICS));
            return 0;
        case WM_COMMAND:
            switch (LOWORD(wparam)) {
                case ID_LAUNCH: launch_full_app(window); return 0;
                case ID_FOLDER:
                    ShellExecuteW(window, L"open", L"explorer.exe", install_dir, install_dir, SW_SHOW);
                    return 0;
                case ID_CLOSE: DestroyWindow(window); return 0;
            }
            break;
        case WM_DESTROY:
            KillTimer(window, ID_TIMER);
            PostQuitMessage(0);
            return 0;
    }
    return DefWindowProcW(window, message, wparam, lparam);
}

static int run_monitor(HINSTANCE instance, int show) {
    if (!module_directory(install_dir, MAX_PATH)) return 1;
    WNDCLASSEXW class_info = {0};
    class_info.cbSize = sizeof(class_info);
    class_info.lpfnWndProc = app_window_proc;
    class_info.hInstance = instance;
    class_info.hCursor = LoadCursor(NULL, IDC_ARROW);
    class_info.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
    class_info.lpszClassName = APP_CLASS;
    if (!RegisterClassExW(&class_info)) return 1;
    HWND window = CreateWindowExW(0, APP_CLASS, L"WinPulse Native Launcher v1.2.0",
        WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, 620, 260,
        NULL, NULL, instance, NULL);
    if (!window) return 1;
    ShowWindow(window, show);
    UpdateWindow(window);
    MSG message;
    while (GetMessageW(&message, NULL, 0, 0) > 0) {
        TranslateMessage(&message);
        DispatchMessageW(&message);
    }
    return (int)message.wParam;
}

#ifdef SETUP_MODE

typedef struct {
    const wchar_t *relative_path;
    const unsigned char *data;
    unsigned long size;
} PayloadFile;
#include "payload.h"

static int ensure_directory(const wchar_t *path) {
    int result = SHCreateDirectoryExW(NULL, path, NULL);
    return result == ERROR_SUCCESS || result == ERROR_ALREADY_EXISTS;
}

static int write_payload(const wchar_t *root, const PayloadFile *file) {
    wchar_t full[MAX_PATH];
    if (!join_path(full, MAX_PATH, root, file->relative_path)) return 0;
    wchar_t parent[MAX_PATH];
    if (swprintf(parent, MAX_PATH, L"%ls", full) <= 0) return 0;
    wchar_t *slash = wcsrchr(parent, L'\\');
    if (!slash) return 0;
    *slash = L'\0';
    if (!ensure_directory(parent)) return 0;
    HANDLE output = CreateFileW(full, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (output == INVALID_HANDLE_VALUE) return 0;
    unsigned long offset = 0;
    int ok = 1;
    while (offset < file->size) {
        DWORD written = 0;
        DWORD remaining = file->size - offset;
        if (!WriteFile(output, file->data + offset, remaining, &written, NULL) || !written) {
            ok = 0;
            break;
        }
        offset += written;
    }
    if (!CloseHandle(output)) ok = 0;
    return ok;
}

static int create_start_menu_shortcut(const wchar_t *root) {
    wchar_t programs[MAX_PATH];
    wchar_t folder[MAX_PATH];
    wchar_t link_path[MAX_PATH];
    wchar_t target[MAX_PATH];
    IShellLinkW *shell_link = NULL;
    IPersistFile *persist = NULL;
    int com_initialized = 0;
    int ok = 0;
    if (FAILED(SHGetFolderPathW(NULL, CSIDL_PROGRAMS, NULL, 0, programs))) return 0;
    if (!join_path(folder, MAX_PATH, programs, L"WinPulse")) return 0;
    if (!ensure_directory(folder)) return 0;
    if (!join_path(link_path, MAX_PATH, folder, L"WinPulse.lnk")) return 0;
    if (!join_path(target, MAX_PATH, root, L"WinPulse.exe")) return 0;

    HRESULT hr = CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    if (FAILED(hr) && hr != RPC_E_CHANGED_MODE) return 0;
    com_initialized = SUCCEEDED(hr);
    hr = CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER,
        &IID_IShellLinkW, (void **)&shell_link);
    if (FAILED(hr) || !shell_link) goto cleanup;
    if (FAILED(shell_link->lpVtbl->SetPath(shell_link, target))) goto cleanup;
    if (FAILED(shell_link->lpVtbl->SetWorkingDirectory(shell_link, root))) goto cleanup;
    if (FAILED(shell_link->lpVtbl->SetDescription(shell_link, L"WinPulse Native Launcher"))) goto cleanup;
    hr = shell_link->lpVtbl->QueryInterface(shell_link, &IID_IPersistFile, (void **)&persist);
    if (FAILED(hr) || !persist) goto cleanup;
    if (FAILED(persist->lpVtbl->Save(persist, link_path, TRUE))) goto cleanup;
    ok = 1;

cleanup:
    if (persist) persist->lpVtbl->Release(persist);
    if (shell_link) shell_link->lpVtbl->Release(shell_link);
    if (com_initialized) CoUninitialize();
    return ok;
}

static int install_suite(void) {
    wchar_t local_app_data[MAX_PATH];
    if (FAILED(SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, 0, local_app_data))) return 0;
    wchar_t root[MAX_PATH];
    if (!join_path(root, MAX_PATH, local_app_data, L"Programs\\WinPulse")) return 0;
    if (!ensure_directory(root)) return 0;
    for (size_t i = 0; i < PAYLOAD_FILE_COUNT; ++i) {
        if (!write_payload(root, &PAYLOAD_FILES[i])) return 0;
    }
    return create_start_menu_shortcut(root) ? 1 : 2;
}

static int run_setup(void) {
    int choice = MessageBoxW(NULL,
        L"Install WinPulse 1.2.0 for the current user?\n\n"
        L"This installs the native launcher, Python suite sources, and requirements under %LOCALAPPDATA%\\Programs\\WinPulse.\n"
        L"Python 3.11+ and the listed dependencies are required for the full PyQt6 application.",
        L"WinPulse Setup", MB_YESNO | MB_ICONQUESTION);
    if (choice != IDYES) return 0;
    int install_result = install_suite();
    if (install_result == 0) {
        MessageBoxW(NULL, L"Installation failed while writing files. Check permissions and available disk space.",
            L"WinPulse Setup", MB_OK | MB_ICONERROR);
        return 1;
    }
    if (install_result == 2) {
        MessageBoxW(NULL, L"Files were installed, but the Start Menu shortcut could not be created. Run WinPulse.exe from %LOCALAPPDATA%\\Programs\\WinPulse.",
            L"WinPulse Setup warning", MB_OK | MB_ICONWARNING);
        return 0;
    }
    MessageBoxW(NULL,
        L"WinPulse was installed for the current user.\n\n"
        L"Open the Start Menu or run WinPulse.exe. For the full cleaner, install Python 3.11+ and requirements.txt first.\n"
        L"This executable is unsigned; verify its SHA-256 hash before installation.",
        L"WinPulse Setup complete", MB_OK | MB_ICONINFORMATION);
    return 0;
}

#endif

int WINAPI WinMain(HINSTANCE instance, HINSTANCE previous, LPSTR command_line, int show) {
    (void)previous;
    (void)command_line;
#ifdef SETUP_MODE
    (void)show;
    return run_setup();
#else
    return run_monitor(instance, show);
#endif
}
