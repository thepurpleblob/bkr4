<?php

require __DIR__ . '/santa-availability.php';

function check(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}

function session(string $time, $capacity, $available): array
{
    return [
        'eventCatID' => 42858, 'date' => '2026-12-07', 'time' => $time, 'status' => 'Active',
        'capacity' => $capacity, 'spacesAvailable' => $available,
    ];
}

$logPath = tempnam(sys_get_temp_dir(), 'santa-log-');
$previousLog = ini_set('error_log', $logPath);
$previousLogErrors = ini_set('log_errors', '1');
try {
    $diagnostics = buildSantaAvailability([42858 => [
        session('10:00:00', 100, 50),
        session('10:00:30', 100, 50),
        session('11:00:00', 0, 0),
        session('12:00:00', 100, '5'),
        session('13:00:00', 100, -1),
        session('14:00:00', 100, 101),
        session('15:00:00', 100, 0),
        session('16:00:00', null, null),
    ]], 'now');
    $log = file_get_contents($logPath);
    check(substr_count($log, 'Santa availability: event 42858, 2026-12-07') === 6, 'Expected one diagnostic per invalid session.');
    check(str_contains($log, '10:00: duplicate event session'), 'Duplicate diagnostic missing.');
    check(str_contains($log, '11:00: capacity must be a positive integer (capacity=0, spacesAvailable=0)'), 'Capacity diagnostic missing.');
    check(str_contains($log, '12:00: spacesAvailable must be a non-negative integer (capacity=100, spacesAvailable=string)'), 'Non-integer diagnostic missing.');
    check(str_contains($log, '13:00: spacesAvailable must be a non-negative integer (capacity=100, spacesAvailable=-1)'), 'Negative availability diagnostic missing.');
    check(str_contains($log, '14:00: spacesAvailable exceeds capacity (capacity=100, spacesAvailable=101)'), 'Excess availability diagnostic missing.');
    check(str_contains($log, '16:00: capacity must be a positive integer; spacesAvailable must be a non-negative integer (capacity=null, spacesAvailable=null)'), 'Missing data diagnostic missing.');
    foreach (['10:00', '11:00', '12:00', '13:00', '14:00', '16:00'] as $time) {
        check($diagnostics['dates'][0]['levels'][$time] === 'unknown', "Invalid session at $time must be unknown.");
    }
    check($diagnostics['dates'][0]['levels']['15:00'] === 'sold-out', 'Valid sold-out session changed.');
} finally {
    ini_set('error_log', $previousLog);
    ini_set('log_errors', $previousLogErrors);
    unlink($logPath);
}
echo "Santa availability logging tests passed.\n";
