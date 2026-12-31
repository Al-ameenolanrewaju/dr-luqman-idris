<?php
declare(strict_types=1);

header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: strict-origin-when-cross-origin');
header('Cache-Control: no-store');

function respond(array $payload, int $status = 200): never {
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

function fail(string $message, int $status = 400): never {
    respond(['error' => $message], $status);
}

function request_json(): array {
    $raw = file_get_contents('php://input');
    if ($raw === false || $raw === '') return [];
    $data = json_decode($raw, true);
    if (!is_array($data)) fail('Invalid JSON request.', 400);
    return $data;
}

function uuid_v4(): string {
    $bytes = random_bytes(16);
    $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
    $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
    $hex = bin2hex($bytes);
    return sprintf('%s-%s-%s-%s-%s', substr($hex,0,8), substr($hex,8,4), substr($hex,12,4), substr($hex,16,4), substr($hex,20));
}

function require_admin(): void {
    if (empty($_SESSION['admin_authenticated'])) fail('Please sign in to continue.', 401);
}

function require_csrf(): void {
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    $saved = $_SESSION['csrf_token'] ?? '';
    if (!is_string($sent) || !is_string($saved) || $saved === '' || !hash_equals($saved, $sent)) {
        fail('Your session has expired. Please sign in again.', 419);
    }
}

$configPath = dirname(__DIR__, 2) . '/dr-private-config.php';
if (!is_file($configPath)) fail('The website service is not configured. Contact the site administrator.', 503);
$config = require $configPath;
if (!is_array($config) || empty($config['database']) || empty($config['admin_password']) || empty($config['storage_dir'])) {
    fail('The website service configuration is incomplete.', 503);
}

$isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
    || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => $isHttps,
    'httponly' => true,
    'samesite' => 'Strict',
]);
session_start();

try {
    $db = $config['database'];
    $dsn = sprintf('mysql:host=%s;dbname=%s;charset=%s', $db['host'], $db['name'], $db['charset'] ?? 'utf8mb4');
    $pdo = new PDO($dsn, $db['user'], $db['password'], [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
} catch (Throwable $error) {
    error_log('Dr site database connection failed: ' . $error->getMessage());
    fail('The website service is temporarily unavailable.', 503);
}

$action = (string)($_GET['action'] ?? '');
$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');

if ($action === 'session' && $method === 'GET') {
    $authenticated = !empty($_SESSION['admin_authenticated']);
    if ($authenticated && empty($_SESSION['csrf_token'])) $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    respond(['authenticated' => $authenticated, 'csrfToken' => $authenticated ? $_SESSION['csrf_token'] : '']);
}

if ($action === 'login' && $method === 'POST') {
    $body = request_json();
    $password = (string)($body['password'] ?? '');
    if ($password === '' || !hash_equals((string)$config['admin_password'], $password)) {
        usleep(250000);
        fail('Incorrect password. Please try again.', 401);
    }
    session_regenerate_id(true);
    $_SESSION['admin_authenticated'] = true;
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    respond(['authenticated' => true, 'csrfToken' => $_SESSION['csrf_token']]);
}

if ($action === 'logout' && $method === 'POST') {
    require_admin();
    require_csrf();
    $_SESSION = [];
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', time() - 42000, $params['path'], $params['domain'] ?? '', $params['secure'], $params['httponly']);
    }
    session_destroy();
    respond(['ok' => true]);
}

if ($action === 'videos' && $method === 'GET') {
    $rows = $pdo->query('SELECT id, title, file_name, category, created_at FROM videos ORDER BY created_at DESC')->fetchAll();
    $videos = array_map(static function (array $row): array {
        return [
            'id' => $row['id'],
            'title' => $row['title'],
            'fileName' => $row['file_name'],
            'category' => $row['category'],
            'savedAt' => strtotime($row['created_at']) * 1000,
            'url' => 'api/video.php?id=' . rawurlencode($row['id']),
            'source' => 'upload',
        ];
    }, $rows);
    respond(['videos' => $videos]);
}

if ($action === 'videos' && $method === 'DELETE') {
    require_admin();
    require_csrf();
    $id = (string)($_GET['id'] ?? '');
    $stmt = $pdo->prepare('SELECT storage_name FROM videos WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    if (!$row) fail('Video not found.', 404);
    $delete = $pdo->prepare('DELETE FROM videos WHERE id = ?');
    $delete->execute([$id]);
    $path = rtrim((string)$config['storage_dir'], DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . basename($row['storage_name']);
    if (is_file($path)) @unlink($path);
    respond(['ok' => true]);
}

if ($action === 'upload' && $method === 'POST') {
    require_admin();
    require_csrf();
    if (!isset($_FILES['video']) || !is_uploaded_file($_FILES['video']['tmp_name'])) fail('Choose a video file to upload.');
    $file = $_FILES['video'];
    if (($file['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) fail('The upload did not complete. Check the server upload-size limits.');
    $maxBytes = (int)($config['max_video_bytes'] ?? 536870912);
    if ((int)$file['size'] < 1 || (int)$file['size'] > $maxBytes) fail('The video is empty or exceeds the configured upload limit.', 413);
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = $finfo->file($file['tmp_name']) ?: '';
    $allowed = ['video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska'];
    if (!in_array($mime, $allowed, true)) fail('Unsupported video format. Upload MP4, WebM, MOV, or MKV.');
    $title = trim((string)($_POST['title'] ?? ''));
    $category = trim((string)($_POST['category'] ?? 'Other'));
    $categories = ['Quran', 'Hadith', 'Islamic Lectures', 'Reflections', 'Community Events', 'Other'];
    if ($title === '') $title = pathinfo((string)$file['name'], PATHINFO_FILENAME);
    $title = mb_substr($title, 0, 180);
    if (!in_array($category, $categories, true)) $category = 'Other';
    $storageDir = rtrim((string)$config['storage_dir'], DIRECTORY_SEPARATOR);
    if (!is_dir($storageDir) && !mkdir($storageDir, 0750, true) && !is_dir($storageDir)) fail('Video storage is not writable.', 503);
    $id = uuid_v4();
    $storageName = $id . '.' . match ($mime) {
        'video/webm' => 'webm',
        'video/quicktime' => 'mov',
        'video/x-matroska' => 'mkv',
        default => 'mp4',
    };
    $destination = $storageDir . DIRECTORY_SEPARATOR . $storageName;
    if (!move_uploaded_file($file['tmp_name'], $destination)) fail('The server could not store this video.', 500);
    try {
        $stmt = $pdo->prepare('INSERT INTO videos (id, title, file_name, category, storage_name, mime_type, file_size) VALUES (?, ?, ?, ?, ?, ?, ?)');
        $stmt->execute([$id, $title, basename((string)$file['name']), $category, $storageName, $mime, (int)$file['size']]);
    } catch (Throwable $error) {
        @unlink($destination);
        error_log('Dr site video record failed: ' . $error->getMessage());
        fail('The video could not be added to the library.', 500);
    }
    respond(['ok' => true, 'id' => $id]);
}

if ($action === 'events' && $method === 'GET') {
    $rows = $pdo->query('SELECT id, title, event_date, location, description FROM events ORDER BY event_date ASC')->fetchAll();
    $events = array_map(static function (array $row): array {
        return [
            'id' => $row['id'],
            'title' => $row['title'],
            'date' => date(DATE_ATOM, strtotime($row['event_date'])),
            'event_date' => date(DATE_ATOM, strtotime($row['event_date'])),
            'location' => $row['location'],
            'description' => $row['description'],
        ];
    }, $rows);
    respond(['events' => $events]);
}

if ($action === 'events' && $method === 'POST') {
    require_admin();
    require_csrf();
    $body = request_json();
    $title = trim((string)($body['title'] ?? ''));
    $date = trim((string)($body['date'] ?? ''));
    $location = trim((string)($body['location'] ?? ''));
    $description = trim((string)($body['description'] ?? ''));
    if ($title === '' || $date === '') fail('Event title and date are required.');
    try { $eventDate = (new DateTimeImmutable($date))->format('Y-m-d H:i:s'); }
    catch (Throwable) { fail('Enter a valid event date and time.'); }
    $id = uuid_v4();
    $stmt = $pdo->prepare('INSERT INTO events (id, title, event_date, location, description) VALUES (?, ?, ?, ?, ?)');
    $stmt->execute([$id, mb_substr($title,0,180), $eventDate, mb_substr($location,0,180), $description]);
    respond(['ok' => true, 'id' => $id], 201);
}

if ($action === 'events' && $method === 'DELETE') {
    require_admin();
    require_csrf();
    $id = (string)($_GET['id'] ?? '');
    $stmt = $pdo->prepare('DELETE FROM events WHERE id = ?');
    $stmt->execute([$id]);
    if ($stmt->rowCount() === 0) fail('Event not found.', 404);
    respond(['ok' => true]);
}

fail('Unknown API action or unsupported method.', 404);
