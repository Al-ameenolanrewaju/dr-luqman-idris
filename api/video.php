<?php
declare(strict_types=1);

header('X-Content-Type-Options: nosniff');
header('Cache-Control: public, max-age=3600');

$configPath = dirname(__DIR__, 2) . '/dr-private-config.php';
if (!is_file($configPath)) { http_response_code(503); exit('Video service unavailable.'); }
$config = require $configPath;
if (!is_array($config) || empty($config['database']) || empty($config['storage_dir'])) { http_response_code(503); exit('Video service unavailable.'); }

try {
    $db = $config['database'];
    $dsn = sprintf('mysql:host=%s;dbname=%s;charset=%s', $db['host'], $db['name'], $db['charset'] ?? 'utf8mb4');
    $pdo = new PDO($dsn, $db['user'], $db['password'], [PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC, PDO::ATTR_EMULATE_PREPARES => false]);
    $id = (string)($_GET['id'] ?? '');
    $stmt = $pdo->prepare('SELECT storage_name, mime_type, file_size FROM videos WHERE id = ?');
    $stmt->execute([$id]);
    $video = $stmt->fetch();
    if (!$video) { http_response_code(404); exit('Video not found.'); }
    $path = rtrim((string)$config['storage_dir'], DIRECTORY_SEPARATOR) . DIRECTORY_SEPARATOR . basename($video['storage_name']);
    if (!is_file($path) || !is_readable($path)) { http_response_code(404); exit('Video file not found.'); }
    $size = filesize($path);
    $start = 0;
    $end = $size - 1;
    $status = 200;
    if (isset($_SERVER['HTTP_RANGE']) && preg_match('/bytes=(\d*)-(\d*)/', $_SERVER['HTTP_RANGE'], $matches)) {
        if ($matches[1] === '' && $matches[2] === '') { http_response_code(416); exit; }
        if ($matches[1] === '') {
            $length = (int)$matches[2];
            $start = max(0, $size - $length);
        } else {
            $start = (int)$matches[1];
            if ($matches[2] !== '') $end = min($end, (int)$matches[2]);
        }
        if ($start > $end || $start >= $size) { header('Content-Range: bytes */' . $size); http_response_code(416); exit; }
        $status = 206;
    }
    http_response_code($status);
    header('Content-Type: ' . $video['mime_type']);
    header('Accept-Ranges: bytes');
    header('Content-Length: ' . ($end - $start + 1));
    header('Content-Disposition: inline');
    if ($status === 206) header("Content-Range: bytes $start-$end/$size");
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'HEAD') exit;
    $handle = fopen($path, 'rb');
    if ($handle === false) { http_response_code(500); exit; }
    fseek($handle, $start);
    $remaining = $end - $start + 1;
    while ($remaining > 0 && !feof($handle)) {
        $chunk = fread($handle, min(1024 * 1024, $remaining));
        if ($chunk === false || $chunk === '') break;
        echo $chunk;
        $remaining -= strlen($chunk);
        flush();
    }
    fclose($handle);
} catch (Throwable $error) {
    error_log('Dr site video stream failed: ' . $error->getMessage());
    http_response_code(503);
    exit('Video service unavailable.');
}
