Feature: Exchange rates
  As a trader
  I want every currency priced in one unit I choose, both what shops ask and what they pay
  So that I can compare currencies at a glance and convert between them

  Background:
    Given shops trade netherite, diamonds, emeralds and Bb coins with each other
    When I open the exchange rates dialog

  Scenario: Every currency is priced in diamonds, the most valuable first
    Then the rates are in "Diamond"
    And the rates read:
      | Currency        | Buy    | Sell   |
      | Netherite ingot | 144    | 72     |
      | Diamond         | 1      | 1      |
      | Emerald         | 0.0069 | 0.0067 |
      | Bb coin         | —      | 0.13   |
    And "Bb coin" is listed apart, under the core currencies

  Scenario: Buy and Sell say who pays whom
    Then the "Buy" column explains "Buy: what shops ask. You pay this much for 1"
    And the "Sell" column explains "Sell: what shops pay. You get this much for 1"

  Scenario: Switching the unit prices every currency in emeralds, estimates marked
    When I show the rates in "Emerald"
    Then the rates are in "Emerald"
    And the rates read:
      | Currency        | Buy     | Sell    |
      | Netherite ingot | ≈21,600 | ≈10,368 |
      | Diamond         | 150     | 144     |
      | Emerald         | 1       | 1       |
      | Bb coin         | —       | ≈18     |
    And the rate of "Bb coin" is an estimate through "Diamond"

  Scenario: The converter turns an amount of one currency into another, and back
    Then the converter reads "Buy 16 · Sell 8 Diamond block"
    When I convert 2 of them
    Then the converter reads "Buy 32 · Sell 16 Diamond block"
    When I swap the converter's currencies
    Then the converter reads "Buy 0.25 · Sell 0.13 Netherite ingot"

  Scenario: On a phone the rates and the converter fit the screen
    When I view the dialog on a phone 390 pixels wide
    Then nothing in the exchange rates dialog scrolls sideways
    And the converter's controls are at least 44 pixels tall
