Feature: Flip alert
  As a trader
  I want a notification when the best flips change
  So that I can act on a new flip before someone else does

  Background:
    Given the trade viewer runs with changing shop data and a controlled clock
    And no other shops are open
    And the shops trade "Iron ingot" in a flip worth 10 Emerald
    And the shops trade "Gold ingot" in a flip worth 8 Emerald
    And the shops trade "Copper ingot" in a flip worth 6 Emerald

  @flip-alerts
  Scenario: A flip that enters the top 3 alerts, with the one it pushes out
    Given the flip alert is on
    And I open the trade viewer
    And the flip alert has recorded the best flips
    When a flip in "Coal" worth 12 Emerald appears
    Then I see the flip alert "🔔 Top 3 flips changed. New: Coal +12 Emerald. Gone: Copper ingot +6 Emerald"
    When I click "Show" on the flip alert
    Then the Opportunities dialog shows 4 flips

  @flip-alerts
  Scenario: A flip that leaves the top 3 alerts
    Given the flip alert is on
    And I open the trade viewer
    And the flip alert has recorded the best flips
    When the flip in "Gold ingot" is gone
    Then I see the flip alert "🔔 Top 3 flips changed. Gone: Gold ingot +8 Emerald"

  @flip-alerts
  Scenario: A flip below the top 3 stays quiet
    Given the shops trade "Coal" in a flip worth 4 Emerald
    And the flip alert is on
    And I open the trade viewer
    And the flip alert has recorded the best flips
    When the flip in "Coal" is gone
    Then no flip alert is shown

  @flip-alerts
  Scenario: Flips that change places within the top 3 stay quiet
    Given the flip alert is on
    And I open the trade viewer
    And the flip alert has recorded the best flips
    When the flip in "Copper ingot" grows to 9 Emerald
    Then no flip alert is shown

  @flip-alerts
  Scenario: The same flip at another pair of shops counts once and stays quiet
    Given the flip alert is on
    And I open the trade viewer
    And the flip alert has recorded the best flips
    When the flip in "Iron ingot" worth 10 Emerald opens at another pair of shops too
    Then no flip alert is shown
    When I open the Round trips tab of the Opportunities dialog
    Then the Opportunities dialog shows 3 flips

  @flip-alerts
  Scenario: Nothing alerts until the alert is turned on
    Given I open the trade viewer
    When the shop data changes with a new flip in "Coal" worth 12 Emerald
    Then no flip alert is shown
    And the flips were not checked

  @flip-alerts @notifications
  Scenario: Turn the flip alert on with the bell in the Opportunities dialog's header
    Given the browser can show notifications
    And I open the trade viewer
    When I open the Opportunities dialog
    Then the flip alert bell is off
    When I turn on the flip alert
    Then I should see the message "Flip alert on: shown in this page when a flip enters or leaves the top 3."
    And the flip alert bell says "Alerts on — in this page only"
    When I close the Opportunities dialog
    And a flip in "Coal" worth 12 Emerald appears
    Then I see the flip alert "🔔 Top 3 flips changed. New: Coal +12 Emerald. Gone: Copper ingot +6 Emerald"

  @flip-alerts
  Scenario: A flip alert turned on in an earlier visit shows as on, and the bell turns it off
    Given the flip alert is on
    And I open the trade viewer
    When I open the Opportunities dialog
    Then the flip alert bell is on
    When I turn off the flip alert
    Then the flip alert bell is off
    And the flip alert is off for the next visit

  @flip-alerts @notifications
  Scenario: Turning the flip alert on offers system notifications
    Given the browser can show notifications
    And I open the trade viewer
    When I open the Opportunities dialog
    And I turn on the flip alert
    And I click "Enable notifications" on the message
    Then the flip alert bell says "Alerts on — system notification with sound"

  @flip-alerts @notifications
  Scenario: An alert in the tab in front also shows a system notification and plays a sound
    Given the browser can show notifications
    And notifications for price alerts are on
    And the flip alert is on
    And I open the trade viewer
    And the flip alert has recorded the best flips
    When a flip in "Coal" worth 12 Emerald appears
    Then a system notification "Top 3 flips changed" opens the Opportunities dialog
    And the alert sound played once

  @flip-alerts @notifications
  Scenario: An alert in a background tab also shows a system notification
    Given the browser can show notifications
    And notifications for price alerts are on
    And the flip alert is on
    And I open the trade viewer
    And the flip alert has recorded the best flips
    When the tab goes to the background
    And a flip in "Coal" worth 12 Emerald appears
    Then a system notification "Top 3 flips changed" opens the Opportunities dialog

  @flip-alerts @notifications
  Scenario: Clicking a flip notification in another window opens the round trips
    Given the flip alert is on
    And I open the trade viewer
    And the flip alert has recorded the best flips
    When the service worker asks to open the Opportunities dialog
    Then the Opportunities dialog shows 3 flips
    And the Buying search is empty

  # Notifications were turned on in an earlier visit: only the browser's block keeps them off
  @flip-alerts @notifications @error
  Scenario: With notifications blocked in the browser, the bell still turns the alert on, in this page only, and says so
    Given the browser blocks notifications
    And notifications for price alerts are on
    And I open the trade viewer
    When I open the Opportunities dialog
    And I turn on the flip alert
    Then I should see the message "Flip alert on, in this page only: notifications are blocked in the browser."
    And the flip alert bell says "Alerts on — in this page only (notifications blocked)"
    When I close the Opportunities dialog
    And a flip in "Coal" worth 12 Emerald appears
    Then I see the flip alert "🔔 Top 3 flips changed. New: Coal +12 Emerald. Gone: Copper ingot +6 Emerald"
    And no system notification was shown

  @flip-alerts @keyboard
  Scenario: The bell works by keyboard, keeping the focus, and Escape gives it back to the Opportunities button
    Given I open the trade viewer
    When I open the Opportunities dialog with the keyboard
    And I press Tab until the flip alert bell has the focus
    And I press "Enter"
    Then the flip alert bell is on
    And the flip alert bell has the focus
    And the flip alert has recorded the best flips
    When I press "Escape"
    Then the Opportunities button has the focus
    When a flip in "Coal" worth 12 Emerald appears
    Then I see the flip alert "🔔 Top 3 flips changed. New: Coal +12 Emerald. Gone: Copper ingot +6 Emerald"

  @flip-alerts @touch
  Scenario: On a touch screen the bell is a tap, made for a finger, and the alert's Show a tap to the flips
    Given I open the trade viewer
    When I tap the Opportunities button
    Then the flip alert bell is at least 44 pixels tall
    When I tap the flip alert bell
    Then the flip alert bell is on
    When I tap the Opportunities dialog's close button
    And a flip in "Coal" worth 12 Emerald appears
    Then I see the flip alert "🔔 Top 3 flips changed. New: Coal +12 Emerald. Gone: Copper ingot +6 Emerald"
    When I tap "Show" on the flip alert
    Then the Opportunities dialog shows 4 flips
