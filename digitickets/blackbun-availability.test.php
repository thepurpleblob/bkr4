<?php

require __DIR__ . '/blackbun-availability.php';

function check(bool $condition, string $message): void
{
    if (!$condition) throw new RuntimeException($message);
}

function session(int $event, string $date, string $time, int $available): array
{
    return [
        'eventCatID' => $event, 'date' => $date, 'time' => $time, 'status' => 'Active',
        'capacity' => 100, 'spacesAvailable' => $available,
    ];
}

$sessions = [];
foreach (BLACKBUN_DATES as $date) {
    foreach (BLACKBUN_EVENT_TIMES as $eventId => $times) {
        foreach ($times as $time) {
            $sessions[$eventId][] = session($eventId, $date, "$time:00", $eventId === 31384 ? 0 : 30);
        }
    }
}
// Sessions on non-running days and outside each category's scheduled times must not affect the table.
$sessions[47426][] = session(47426, '2027-01-01', '10:30:00', 100);
$sessions[47426][] = session(47426, '2026-12-30', '12:30:00', 100);
$sessions[47425][] = session(47425, '2026-12-30', '10:30:00', 100);
$sessions[53693][] = session(53693, '2026-12-30', '12:30:00', 100);

$result = buildBlackbunAvailability($sessions, '2026-12-03T00:00:00+00:00');
check($result['times'] === ['10:30', '12:30', '14:30'], 'Incorrect departure times.');
check(array_column($result['dates'], 'date') === BLACKBUN_DATES, 'Incorrect running dates.');
foreach ($result['dates'] as $day) {
    check($day['levels'] === ['10:30' => 'limited', '12:30' => 'limited', '14:30' => 'limited'],
        'Incorrect availability or unexpected sessions included.');
}

$missing = buildBlackbunAvailability([
    31384 => [session(31384, '2027-01-03', '10:30:00', 0)],
], 'now');
check($missing['dates'][0]['levels'] === ['10:30' => 'sold-out'], 'Missing departures must not be reported as sold out.');

echo "Black Bun availability tests passed.\n";
