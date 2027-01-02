Feature: Exchange rates
  As a trader
  I want to type an amount of one currency and see what it is worth in every other
  So that I never have to work out an exchange rate myself

  Background:
    Given shops trade netherite, diamonds, emeralds and Bb coins with each other
    When I open the exchange rates dialog

  Scenario: One diamond, priced in every other currency, the most valuable first
    Then the calculator asks what 1 "Diamond" is worth when "Buying"
    And the side is explained as "what shops ask for 1 Diamond"
    And the rates read:
      | Currency        | Worth            |
      | Netherite ingot | 1 per 72 Diamond |
      | Emerald block   | 16.7             |
      | Emerald         | 150              |
      | Bb coin         | 8                |
    And "Bb coin" is listed apart, under the core currencies

  Scenario: Selling shows what shops pay, and a dash where no shop pays
    When I choose "Selling"
    Then the side is explained as "what shops pay for 1 Diamond"
    And the rates read:
      | Currency        | Worth             |
      | Netherite ingot | 1 per 144 Diamond |
      | Emerald block   | 16                |
      | Emerald         | 144               |
      | Bb coin         | —                 |
    And "Bb coin" is muted, as no shop pays it

  Scenario: Changing the amount changes every row, and a screen reader hears the first two
    When I type the amount 9
    Then the rates read:
      | Currency        | Worth            |
      | Netherite ingot | 1 per 72 Diamond |
      | Emerald block   | 150              |
      | Emerald         | 1,350            |
      | Bb coin         | 72               |
    And a screen reader hears the rates "Buying: 9 Diamond is worth 1 Netherite ingot for every 72 Diamond, 150 Emerald block"

  Scenario: Values below 1 read the other way round, never as long decimals
    Then "Netherite ingot" reads "1 per 72 Diamond", explained as "1 Netherite ingot for every 72 Diamond"
    When I type the amount 36
    Then "Netherite ingot" reads "½"

  # "1 per 72 Diamond" is one line, as an amount is: the list holds still while the amount is typed
  Scenario: The rows keep their height whichever way their values read
    Then typing the amounts "36, 9, 100, 1" never changes a rate row's height

  Scenario: Tapping a currency makes it the source and keeps the amount
    When I type the amount 2
    And I tap "Netherite ingot"
    Then the calculator asks what 2 "Netherite ingot" is worth when "Buying"
    And the rates read:
      | Currency      | Worth   |
      | Diamond block | 32      |
      | Diamond       | 288     |
      | Emerald block | ≈4,800  |
      | Emerald       | ≈43,200 |
      | Bb coin       | ≈2,304  |
    When I choose "Selling"
    Then the rates read:
      | Currency      | Worth   |
      | Diamond block | 16      |
      | Diamond       | 144     |
      | Emerald block | ≈2,304  |
      | Emerald       | ≈20,736 |
      | Bb coin       | —       |

  Scenario: An estimate is marked and its tooltip says what it goes through
    When I tap "Netherite ingot"
    Then the value in "Emerald" is an estimate through "Diamond"

  @touch
  Scenario: On a phone the calculator fits the screen
    When I view the dialog on a phone 390 pixels wide
    Then nothing in the exchange rates dialog scrolls sideways
    And the amount opens the number keypad

  # Arrows change a closed select and move the radio group's choice; Enter on a row makes it the source
  # and takes the focus back up to the question, so the next change starts there
  @keyboard
  Scenario: The keyboard alone asks the calculator: the amount, the currency, the side, and a row's currency
    When I press "Escape"
    Then the exchange rates dialog should be closed, its button focused
    When I press "Enter"
    Then the focus should be on the exchange rates' "body"
    When I press "Tab"
    Then the focus should be on the exchange rates' "amount"
    When I type "9" with the keyboard
    And I press "Tab"
    And I press "ArrowDown"
    Then the calculator asks what 9 "Emerald block" is worth when "Buying"
    When I press "Tab"
    And I press "ArrowRight"
    Then the calculator asks what 9 "Emerald block" is worth when "Selling"
    And the focus should be on the exchange rates' "Selling"
    When I press "Tab"
    And I press "Enter"
    Then the calculator asks what 9 "Netherite ingot" is worth when "Selling"
    And the focus should be on the exchange rates' "currency"

  Scenario: A well-stocked cheaper shop sets a reasonable rate despite overpriced listings
    Given playtime certificates are stocked deeply at 16 diamond blocks alongside dearer listings up to 64
    When I open the exchange rates dialog
    And I tap "Playtime certificate"
    Then "Diamond block" reads a rate between 16 and 18

  Scenario: Smoothed 30-day market history holds a rate steady after a buyout
    Given shops ask 22 diamond blocks for a playtime certificate while 30-day history holds 16
    When I open the exchange rates dialog
    And I tap "Playtime certificate"
    Then "Diamond block" reads a rate between 16 and 17

  @error
  Scenario: Rates still load from live stock when market price history is unreachable
    Given market price history cannot be reached and playtime certificates are stocked deeply at 16 diamond blocks
    When I open the exchange rates dialog
    And I tap "Playtime certificate"
    Then "Diamond block" reads a rate between 16 and 18

  Scenario: Each rate row can expand its 30-day currency-graph history, even for composed pairs
    Given exchange rate history is available for playtime certificates in emeralds
    When I open the exchange rates dialog
    And I tap "Playtime certificate"
    And I open the rate history for "Emerald block"
    Then the rate history chart for "Emerald block" shows "30-day rate (Buying)"
    When I choose "Selling"
    Then the rate history chart for "Emerald block" shows "30-day rate (Selling)"

  Scenario: Rate history without recorded points says there is none yet
    Given market price history cannot be reached and playtime certificates are stocked deeply at 16 diamond blocks
    When I open the exchange rates dialog
    And I tap "Playtime certificate"
    And I open the rate history for "Diamond block"
    Then the rate history chart for "Diamond block" shows "No 30-day rate history yet for this pair."

  # ADR-067 §5: a failed load says so where it is told, with Try again; it is not mistaken for "no data"
  @error
  Scenario: Rate history that cannot be loaded says so, and Try again loads it
    Given exchange rate history is available for playtime certificates in emeralds
    And the rate history cannot be had until the connection is back
    When I open the exchange rates dialog
    And I tap "Playtime certificate"
    And I open the rate history for "Emerald block"
    Then the rate history for "Emerald block" says it couldn't load
    When the connection is back
    And I press Try again on the rate history for "Emerald block"
    Then the rate history chart for "Emerald block" shows "30-day rate (Buying)"
